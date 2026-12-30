import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { currentAcademicYear } from '../../domain/academic-year.js';
import { gradingSelectionQuery } from '../../domain/grading-selection.js';
import type { HomeData, HomeTask } from '../../teaching/types.js';
import type { Database } from '../db/index.js';
import {
	assessmentDeadlines,
	assessments,
	classes,
	correctionProposals,
	corrections,
	gradeFinalizations,
	modules,
	quizDrafts,
	quizGradeReports,
	quizRuns,
	rubricGroups,
	rubricLines,
	scores,
	students,
	teachingContexts
} from '../db/schema.js';
import { activeClassFilter } from './annual-access.js';
import { getHomeData } from './service.js';

const scope = {
	moduleId: modules.id,
	moduleTitle: modules.title,
	contextId: teachingContexts.id,
	classId: classes.id,
	className: classes.name,
	academicYear: classes.academicYear
};

// Private dashboard only. The module-only MCP read must not acquire grading permissions.
export async function getHomeTasks(db: Database, teacherId: string, now: Date): Promise<HomeTask[]> {
	const year = currentAcademicYear(now);
	const available = and(isNull(modules.pausedAt), isNull(teachingContexts.archivedAt), activeClassFilter(db));
	const writable = and(available, eq(classes.academicYear, year), isNull(gradeFinalizations.finalizedAt));
	const assessment = sql<string>`json_extract(${correctionProposals.payload}, '$.assessmentId')`;
	const pending = sql`${corrections.status} = 'to_evaluate' or (
		${corrections.status} = 'graded' and not (${assessments.kind} = 'project' and ${corrections.latenessDecision} = 'refused')
		and (${corrections.needsReview} or
			(${assessments.kind} = 'project' and ${assessmentDeadlines.dueAt} is not null and ${corrections.submittedAt} is null and ${corrections.latenessDecision} = 'automatic')
			or exists (select 1 from ${rubricLines}
				join ${rubricGroups} on ${rubricGroups.id} = ${rubricLines.groupId}
				left join ${scores} on ${scores.correctionId} = ${corrections.id} and ${scores.lineId} = ${rubricLines.id}
				where ${rubricLines.assessmentId} = ${assessments.id} and ${rubricLines.retiredAt} is null and ${rubricGroups.retiredAt} is null
				and (${scores.points} is null or ${scores.points} > ${rubricLines.maxPoints}))))`;
	const [work, proposals, rooms] = await db.batch([
		db
			.select({
				...scope,
				assessmentId: assessments.id,
				title: assessments.title,
				incomplete: sql<number>`count(*) filter (where ${pending})`,
				firstIncomplete: sql<string | null>`min(${corrections.studentId}) filter (where ${pending})`,
				retakes: sql<number>`count(*) filter (where ${corrections.status} = 'absent_justified')`,
				firstRetake: sql<
					string | null
				>`min(${corrections.studentId}) filter (where ${corrections.status} = 'absent_justified')`,
				unchecked: sql<number>`case when ${assessmentDeadlines.dueAt} < ${now.getTime()} then
				(select count(*) from ${students} where ${students.classId} = ${classes.id}) - count(${corrections.id}) else 0 end`
			})
			.from(teachingContexts)
			.innerJoin(modules, eq(modules.id, teachingContexts.moduleId))
			.innerJoin(classes, eq(classes.id, teachingContexts.classId))
			.innerJoin(assessments, and(eq(assessments.moduleId, modules.id), isNull(assessments.retiredAt)))
			.leftJoin(gradeFinalizations, eq(gradeFinalizations.contextId, teachingContexts.id))
			.leftJoin(
				assessmentDeadlines,
				and(
					eq(assessmentDeadlines.contextId, teachingContexts.id),
					eq(assessmentDeadlines.assessmentId, assessments.id)
				)
			)
			.leftJoin(
				corrections,
				and(eq(corrections.contextId, teachingContexts.id), eq(corrections.assessmentId, assessments.id))
			)
			.where(writable)
			.groupBy(teachingContexts.id, assessments.id)
			.orderBy(asc(modules.title), asc(assessments.position)),
		db
			.select({
				...scope,
				title: assessments.title,
				count: sql<number>`count(*)`,
				first: sql<string>`min(${correctionProposals.id})`
			})
			.from(correctionProposals)
			.innerJoin(teachingContexts, eq(teachingContexts.id, correctionProposals.contextId))
			.innerJoin(modules, eq(modules.id, teachingContexts.moduleId))
			.innerJoin(classes, eq(classes.id, teachingContexts.classId))
			.innerJoin(students, and(eq(students.id, correctionProposals.studentId), eq(students.classId, classes.id)))
			.leftJoin(
				assessments,
				and(eq(assessments.id, assessment), eq(assessments.moduleId, modules.id), isNull(assessments.retiredAt))
			)
			.where(
				and(
					available,
					or(eq(correctionProposals.teacherId, teacherId), isNull(correctionProposals.teacherId)),
					or(eq(correctionProposals.state, 'pending'), eq(correctionProposals.commentState, 'pending'))
				)
			)
			.groupBy(teachingContexts.id, assessment)
			.orderBy(asc(modules.title), asc(assessments.position)),
		db
			.select({
				...scope,
				runId: quizRuns.id,
				title: sql<string>`json_extract(${quizDrafts.content}, '$.title')`,
				count: sql<number>`count(*)`
			})
			.from(quizRuns)
			.innerJoin(teachingContexts, eq(teachingContexts.id, quizRuns.contextId))
			.innerJoin(classes, eq(classes.id, teachingContexts.classId))
			.innerJoin(modules, eq(modules.id, teachingContexts.moduleId))
			.leftJoin(gradeFinalizations, eq(gradeFinalizations.contextId, teachingContexts.id))
			.innerJoin(quizDrafts, eq(quizDrafts.id, quizRuns.quizId))
			.innerJoin(sql`json_each(${quizRuns.gradeBaselines}) as entry`, sql`json_extract(entry.value,'$.deferred') = 1`)
			.innerJoin(
				students,
				and(eq(students.classId, classes.id), sql`${students.id} = json_extract(entry.value,'$.studentId')`)
			)
			.leftJoin(
				corrections,
				and(
					eq(corrections.contextId, teachingContexts.id),
					eq(corrections.assessmentId, quizDrafts.assessmentId),
					eq(corrections.studentId, students.id)
				)
			)
			.leftJoin(scores, and(eq(scores.correctionId, corrections.id), eq(scores.lineId, quizDrafts.lineId)))
			.leftJoin(
				quizGradeReports,
				and(eq(quizGradeReports.studentId, students.id), eq(quizGradeReports.quizId, quizRuns.quizId))
			)
			.where(
				and(
					writable,
					eq(quizRuns.teacherId, teacherId),
					eq(quizRuns.status, 'closed'),
					eq(quizDrafts.archived, false),
					eq(quizDrafts.needsReview, false),
					sql`coalesce(${corrections.status},'') not in ('absent_justified','absent_unjustified')`,
					sql`((${scores.points} is null and ${quizGradeReports.id} is null and json_extract(entry.value,'$.absenceRunId') is null) or
					(${scores.points} = 0 and ${quizGradeReports.points}=0 and ${quizGradeReports.source}='absence' and ${quizGradeReports.runId}=json_extract(entry.value,'$.absenceRunId') and ${corrections.revision}=${quizGradeReports.correctionRevision}))`,
					sql`not exists (select 1 from quiz_run as child, json_each(child.grade_baselines) as attempt
					where child.source_run_id=${quizRuns.id} and json_extract(attempt.value,'$.studentId')=${students.id})`
				)
			)
			.groupBy(quizRuns.id)
			.orderBy(asc(quizRuns.createdAt))
	]);
	const tasks: HomeTask[] = [];
	for (const row of work) {
		const add = (kind: HomeTask['kind'], count: number, studentId?: string | null) => {
			if (count <= 0) return;
			const query = gradingSelectionQuery({
				academicYear: row.academicYear,
				classId: row.classId,
				moduleId: row.moduleId,
				contextId: row.contextId
			});
			query.set('vue', 'evaluations');
			query.set('evaluation', row.assessmentId);
			tasks.push({
				kind,
				count,
				moduleId: row.moduleId,
				moduleTitle: row.moduleTitle,
				className: row.className,
				title: row.title,
				href: studentId
					? `/enseignant/notation/${row.contextId}/${studentId}?evaluation=${row.assessmentId}&file=evaluations`
					: '/enseignant/notation?' + query
			});
		};
		add('correction', row.incomplete, row.firstIncomplete);
		add('retake', row.retakes, row.firstRetake);
		add('check', row.unchecked);
	}
	for (const row of proposals) {
		tasks.push({
			kind: 'proposal',
			count: row.count,
			moduleId: row.moduleId,
			moduleTitle: row.moduleTitle,
			className: row.className,
			year: row.academicYear === year ? undefined : row.academicYear,
			title: row.title ?? 'Évaluation indisponible',
			href: '/enseignant/propositions?contexte=' + row.contextId + '&proposition=' + row.first
		});
	}
	for (const row of rooms)
		tasks.push({
			kind: 'retake',
			count: row.count,
			moduleId: row.moduleId,
			moduleTitle: row.moduleTitle,
			className: row.className,
			title: row.title,
			href: '/enseignant/quiz/' + row.runId + '?nouvelle-salle=1'
		});
	return tasks;
}

export async function getTeacherHome(
	db: Database,
	teacherId: string,
	now: Date,
	month?: string | null
): Promise<HomeData> {
	const [home, tasks] = await Promise.all([getHomeData(db, now, month, true), getHomeTasks(db, teacherId, now)]);
	const courses = new Map<string, HomeData['modules'][number]>();
	const add = (item: { moduleId: string; moduleTitle: string; className: string }) => {
		if (!courses.has(item.moduleId))
			courses.set(item.moduleId, {
				id: item.moduleId,
				title: item.moduleTitle,
				classes: [{ name: item.className }],
				paused: false
			});
	};
	if (home.nextLesson) add(home.nextLesson);
	home.upcomingDeadlines?.forEach(add);
	tasks.filter((task) => !task.year).forEach(add);
	for (const course of home.modules) if (!courses.has(course.id) && !course.paused) courses.set(course.id, course);
	return {
		...home,
		tasks,
		modules: [...courses.values()].slice(0, 5),
		inProgress: !!home.nextLesson && Date.parse(home.nextLesson.startsAt) <= now.getTime()
	};
}
