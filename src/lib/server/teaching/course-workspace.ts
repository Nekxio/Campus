import { error } from '@sveltejs/kit';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { currentAcademicYear } from '#lib/domain/academic-year.js';
import type { Database } from '../db/index.js';
import { assessments, classes, modules, quizDrafts, resources, teachingContexts, lessons } from '../db/schema.js';
import { activeLessonFilter } from '../calendar/state.js';
import { getPublishedModulePath } from './student-views.js';

const excerpt = (value: SQL) =>
	sql<string>`case when length(${value}) > 600 then substr(${value}, 1, 600) || '…' else coalesce(${value}, '') end`;

export const getCourseWorkspace = async (
	db: Database,
	moduleId: string,
	contextId?: string | null,
	lessonId?: string | null
) => {
	const [module] = await db
		.select({
			id: modules.id,
			title: modules.title,
			description: modules.description,
			objectives: modules.objectives,
			sourcePath: modules.sourcePath,
			preparation: modules.preparation,
			instructions: excerpt(sql`json_extract(${modules.studentContent}, '$.instructions')`),
			projectInstructions: excerpt(sql`json_extract(${modules.studentContent}, '$.projectInstructions')`),
			pausedAt: modules.pausedAt
		})
		.from(modules)
		.where(eq(modules.id, moduleId))
		.limit(1);
	if (!module) error(404, 'Ce cours est introuvable.');
	const [contexts, contents, links, evaluations, quizTitles, publishedPath] = await Promise.all([
		db
			.select({
				id: teachingContexts.id,
				classId: classes.id,
				className: classes.name,
				academicYear: classes.academicYear
			})
			.from(teachingContexts)
			.innerJoin(classes, eq(classes.id, teachingContexts.classId))
			.where(and(eq(teachingContexts.moduleId, moduleId), isNull(teachingContexts.archivedAt)))
			.orderBy(asc(classes.name)),
		db.all<{ id: string; title: string; kind: 'Exercice' | 'Document'; private: 0 | 1 }>(sql`
			select json_extract(e.value, '$.id') as id, json_extract(e.value, '$.title') as title, 'Exercice' as kind, 0 as private from module m, json_each(m.student_content, '$.exercises') e where m.id = ${moduleId}
			union all select json_extract(d.value, '$.id'), json_extract(d.value, '$.title'), 'Document', json_extract(d.value, '$.status') = 'draft' from module m, json_each(m.student_content, '$.referenceDocuments') d where m.id = ${moduleId}`),
		db
			.select({ id: resources.id, title: resources.label, ...(lessonId && { url: resources.url }) })
			.from(resources)
			.where(eq(resources.moduleId, moduleId))
			.orderBy(asc(resources.position)),
		db
			.select({ id: assessments.id, title: assessments.title, kind: assessments.kind })
			.from(assessments)
			.where(and(eq(assessments.moduleId, moduleId), isNull(assessments.retiredAt)))
			.orderBy(asc(assessments.position)),
		db
			.select({
				id: quizDrafts.id,
				lessonId: quizDrafts.lessonId,
				lineId: quizDrafts.lineId,
				contextId: quizDrafts.contextId,
				title: sql<string>`json_extract(${quizDrafts.content}, '$.title')`
			})
			.from(quizDrafts)
			.innerJoin(teachingContexts, eq(teachingContexts.id, quizDrafts.contextId))
			.where(
				and(
					eq(quizDrafts.moduleId, moduleId),
					eq(quizDrafts.archived, false),
					isNull(teachingContexts.archivedAt),
					eq(teachingContexts.academicYear, currentAcademicYear())
				)
			)
			.orderBy(asc(quizDrafts.createdAt), asc(quizDrafts.id)),
		getPublishedModulePath(db, moduleId)
	]);
	const context =
		contexts.find((item) => item.id === contextId) ??
		contexts.find((item) => item.academicYear === currentAcademicYear()) ??
		contexts[0] ??
		null;
	const quizzes = quizTitles.filter((quiz) => quiz.contextId === context?.id).map(({ id, title }) => ({ id, title }));
	const [lesson] =
		lessonId && context
			? await db
					.select({
						id: lessons.id,
						title: lessons.title,
						exerciseIds: lessons.exerciseIds,
						steps: teachingContexts.preparation
					})
					.from(lessons)
					.innerJoin(teachingContexts, eq(teachingContexts.id, lessons.contextId))
					.where(and(eq(lessons.contextId, context.id), eq(lessons.id, lessonId), activeLessonFilter))
			: [];
	const { preparation, ...course } = module;
	const step = lesson && preparation.progression?.find((s) => s.id === lesson.steps.lessonSteps?.[lesson.id]);
	return {
		module: { ...course, sourceLinks: preparation.sourceLinks },
		...(lesson && {
			lesson: {
				id: lesson.id,
				title: step?.title ?? lesson.title,
				exerciseIds: lesson.exerciseIds,
				resourceIds: step?.resourceIds ?? [],
				quizIds: quizTitles
					.filter(
						(q) =>
							q.contextId === context?.id &&
							(q.lessonId === lesson.id || (!q.lessonId && q.lineId && step?.quizLineIds.includes(q.lineId)))
					)
					.map((q) => q.id)
			}
		}),
		context,
		contents,
		links,
		evaluations,
		quizzes,
		publishedPath
	};
};
