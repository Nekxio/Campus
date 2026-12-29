import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { requireTeacherPage } from '#lib/server/auth/page-access.js';
import { withTeacherDatabase } from '#lib/server/teaching/database.js';
import { modules, quizDrafts, quizRuns, teachingContexts } from '#lib/server/db/schema.js';
import { currentAcademicYear } from '#lib/domain/academic-year.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, setHeaders }) => {
	const teacher = requireTeacherPage(locals);
	setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' });
	return withTeacherDatabase(locals, async (db) => {
		const year = currentAcademicYear();
		const previousRoom = alias(quizRuns, 'previous_quiz_room');
		const [quizzes, courses] = await Promise.all([
			db
				.select({
					id: quizDrafts.id,
					title: sql<string>`json_extract(${quizDrafts.content}, '$.title')`,
					count: sql<number>`json_array_length(${quizDrafts.content}, '$.questions')`,
					moduleId: modules.id,
					course: modules.title,
					contextId: teachingContexts.id,
					className: teachingContexts.className,
					year: teachingContexts.academicYear,
					archived: quizDrafts.archived,
					needsReview: quizDrafts.needsReview,
					lineId: quizDrafts.lineId,
					// Archiving a year retains closed runs but their rooms cannot be opened until it is reopened.
					roomId: sql<
						string | null
					>`case when ${teachingContexts.archivedAt} is null and ${teachingContexts.classId} is not null then ${quizRuns.id} end`,
					roomStatus: quizRuns.status
				})
				.from(quizDrafts)
				.innerJoin(modules, eq(modules.id, quizDrafts.moduleId))
				.innerJoin(teachingContexts, eq(teachingContexts.id, quizDrafts.contextId))
				.leftJoin(
					quizRuns,
					eq(
						quizRuns.id,
						db
							.select({ id: previousRoom.id })
							.from(previousRoom)
							.where(and(eq(previousRoom.quizId, quizDrafts.id), eq(previousRoom.teacherId, teacher.id)))
							.orderBy(desc(previousRoom.createdAt), desc(previousRoom.id))
							.limit(1)
					)
				)
				.orderBy(asc(modules.title), asc(quizDrafts.createdAt), asc(quizDrafts.id)),
			db
				.select({
					moduleId: modules.id,
					title: modules.title,
					contextId: teachingContexts.id,
					className: teachingContexts.className
				})
				.from(teachingContexts)
				.innerJoin(modules, eq(modules.id, teachingContexts.moduleId))
				.where(
					and(
						isNull(modules.pausedAt),
						isNull(teachingContexts.archivedAt),
						isNotNull(teachingContexts.classId),
						eq(teachingContexts.academicYear, year)
					)
				)
				.orderBy(asc(modules.title), asc(teachingContexts.className))
		]);
		return { quizzes, courses, year };
	});
};
