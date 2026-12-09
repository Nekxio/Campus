import { prepareCourseDelivery, type CourseDelivery } from './publications.js';
import {
	annualGradePolicies,
	finalizedStudentGrades,
	gradeFinalizations,
	gradingDraftReceipts
} from '../db/grading-finalization.schema.js';
import { readFrozenGrades } from './grade-finalization-read.js';
import { recordBrowserTeacherActivity, recordTeacherActivity } from '../mcp/activity.js';
import { error } from '@sveltejs/kit';
import { dossierGroupsMatch } from '../../domain/pedagogy.js';
import { and, asc, count, desc, eq, gt, inArray, isNull, isNotNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { batchTransaction, type Database } from '../db/index.js';
import {
	modules,
	classes,
	students,
	teachingContexts,
	assessments,
	rubricGroups,
	rubricLines,
	resultDefinitions,
	assessmentDeadlines,
	corrections,
	scores,
	semesterComments
} from '../db/schema.js';
import {
	correctionWriteSchema,
	rubricUpdateSchema,
	semesterCommentWriteSchema,
	type RubricData,
	type RubricDraft,
	type GradeGridData,
	type StudentGrading,
	type CorrectionWrite
} from '../../domain/grading.js';
import { calculateAssessment } from '../../domain/grade-calculation.js';
import { blockingCorrectionQueue, gradeExportStatus } from '../../domain/grade-export.js';
import { requireRosterEntry } from './roster.js';
import type { z } from 'zod';
import { batches, jsonIdSet, runWriteBatches } from '../db/batches.js';
import { importFingerprint } from '../../domain/module-import.js';
import { McpOperationError, responseTooLarge } from '../../mcp/failure.js';

type Store = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;
const unavailable: () => never = () => error(404, 'Cet élément n’est plus disponible.');
const conflict: () => never = () =>
	error(
		409,
		'Les données ont changé depuis l’ouverture. Vos saisies sont conservées ; rechargez la version actuelle avant de réessayer.'
	);
function validated<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
	const result = schema.safeParse(value);
	if (!result.success) error(422, 'Vérifiez les champs et les règles du barème.');
	return result.data;
}
async function activeContext(db: Store, id: string, includeArchived = false) {
	const [row] = await db
		.select()
		.from(teachingContexts)
		.where(and(eq(teachingContexts.id, id), ...(includeArchived ? [] : [isNull(teachingContexts.archivedAt)])));
	if (!row || !row.classId) unavailable();
	return row;
}
const readRubric = async (
	db: Pick<Store, 'select'>,
	moduleId: string,
	includeArchived = false,
	contextId?: string,
	batch?: Database['batch']
): Promise<RubricData> => {
	const queries = [
		db
			.select({ id: modules.id, title: modules.title, revision: modules.revision })
			.from(modules)
			.where(eq(modules.id, moduleId)),
		db
			.select()
			.from(assessments)
			.where(and(eq(assessments.moduleId, moduleId), isNull(assessments.retiredAt)))
			.orderBy(asc(assessments.position)),
		db
			.select()
			.from(resultDefinitions)
			.where(eq(resultDefinitions.moduleId, moduleId))
			.orderBy(asc(resultDefinitions.position)),
		db
			.select({
				id: teachingContexts.id,
				classId: teachingContexts.classId,
				className: teachingContexts.className,
				academicYear: teachingContexts.academicYear,
				revision: teachingContexts.revision,
				policy: annualGradePolicies.policy,
				policyRevision: annualGradePolicies.revision,
				finalizedAt: gradeFinalizations.finalizedAt
			})
			.from(teachingContexts)
			.leftJoin(annualGradePolicies, eq(annualGradePolicies.academicYear, teachingContexts.academicYear))
			.leftJoin(gradeFinalizations, eq(gradeFinalizations.contextId, teachingContexts.id))
			.where(
				and(
					eq(teachingContexts.moduleId, moduleId),
					contextId ? eq(teachingContexts.id, contextId) : undefined,
					includeArchived ? undefined : isNull(teachingContexts.archivedAt)
				)
			)
			.orderBy(desc(teachingContexts.academicYear), asc(teachingContexts.className))
	] as const;
	const [[module], evaluationRows, outputs, contextRows] = await (batch?.(queries) ?? Promise.all(queries));
	if (!module) unavailable();
	const evaluationIds = evaluationRows.map((v) => v.id);
	const contextIds = contextRows.filter((v) => v.classId).map((v) => v.id);
	const related = [
		db
			.select()
			.from(rubricGroups)
			.where(and(inArray(rubricGroups.assessmentId, evaluationIds), isNull(rubricGroups.retiredAt)))
			.orderBy(asc(rubricGroups.position)),
		db
			.select()
			.from(rubricLines)
			.where(and(inArray(rubricLines.assessmentId, evaluationIds), isNull(rubricLines.retiredAt)))
			.orderBy(asc(rubricLines.position)),
		db.select().from(assessmentDeadlines).where(inArray(assessmentDeadlines.contextId, contextIds))
	] as const;
	const [groups, lines, deadlines] = await (batch?.(related) ??
		Promise.all([
			evaluationIds.length ? related[0] : [],
			evaluationIds.length ? related[1] : [],
			contextIds.length ? related[2] : []
		]));
	return {
		module,
		assessments: evaluationRows.map(({ id, title, kind, purpose }) => ({
			id,
			title,
			kind,
			purpose,
			groups: groups.filter((g) => g.assessmentId === id).map(({ id, title }) => ({ id, title })),
			lines: lines
				.filter((l) => l.assessmentId === id)
				.map(({ id, groupId, label, description, maxPoints }) => ({
					id,
					groupId,
					label,
					description,
					maxPoints
				}))
		})),
		results: outputs.map(({ id, title, rule }) => ({ id, title, rule })),
		contexts: contextRows
			.filter((v) => v.classId)
			.map(({ id, classId, className, academicYear, revision, policy, policyRevision, finalizedAt }) => ({
				...(policy && policyRevision ? { latenessPolicy: { ...policy, revision: policyRevision } } : {}),
				...(finalizedAt ? { gradeFinalizedAt: finalizedAt.toISOString() } : {}),
				id,
				classId,
				className,
				academicYear,
				expectedRevision: revision,
				deadlines: deadlines
					.filter((d) => d.contextId === id && evaluationIds.includes(d.assessmentId))
					.map(({ assessmentId, dueAt, submissionInstructions }) => ({
						assessmentId,
						dueAt: dueAt.toISOString(),
						submissionInstructions
					}))
			}))
	};
};

export const getRubric = (db: Pick<Store, 'select'>, moduleId: string, includeArchived = false, contextId?: string) =>
	readRubric(db, moduleId, includeArchived, contextId);

export const getRubricScoreRanges = async (
	db: Pick<Store, 'select'>,
	moduleId: string
): Promise<Record<string, number>> => {
	const rows = await db
		.select({ lineId: scores.lineId, highest: sql<number>`max(${scores.points})` })
		.from(corrections)
		.innerJoin(scores, eq(scores.correctionId, corrections.id))
		.innerJoin(teachingContexts, eq(teachingContexts.id, corrections.contextId))
		.leftJoin(gradeFinalizations, eq(gradeFinalizations.contextId, corrections.contextId))
		.where(
			and(
				eq(corrections.moduleId, moduleId),
				isNull(teachingContexts.archivedAt),
				isNull(gradeFinalizations.finalizedAt),
				isNotNull(scores.points)
			)
		)
		.groupBy(scores.lineId);
	return Object.fromEntries(rows.map((row) => [row.lineId, row.highest]));
};

export const getRubricForWrite = (
	transaction: Parameters<Parameters<Database['transaction']>[0]>[0],
	moduleId: string
) => {
	const tx = batchTransaction(transaction);
	return readRubric(tx, moduleId, false, undefined, tx.batch.bind(tx));
};

const checkIdentities = async (tx: Store & Pick<Database, 'batch'>, moduleId: string, draft: RubricDraft) => {
	const invalidChild = (table: typeof rubricGroups | typeof rubricLines, expected: (readonly [string, string])[]) =>
		tx
			.select({ id: table.id })
			.from(sql`json_each(${JSON.stringify(expected)}) as incoming`)
			.innerJoin(table, eq(table.id, sql`json_extract(incoming.value, '$[0]')`))
			.where(ne(table.assessmentId, sql`json_extract(incoming.value, '$[1]')`))
			.limit(1);
	const [invalidAssessments, invalidGroups, invalidLines, invalidResults] = await tx.batch([
		tx
			.select({ id: assessments.id })
			.from(assessments)
			.where(
				and(
					inArray(
						assessments.id,
						draft.assessments.map(({ id }) => id)
					),
					ne(assessments.moduleId, moduleId)
				)
			)
			.limit(1),
		invalidChild(
			rubricGroups,
			draft.assessments.flatMap(({ id, groups }) => groups.map((group) => [group.id, id] as const))
		),
		invalidChild(
			rubricLines,
			draft.assessments.flatMap(({ id, lines }) => lines.map((line) => [line.id, id] as const))
		),
		tx
			.select({ id: resultDefinitions.id })
			.from(resultDefinitions)
			.where(
				and(
					inArray(
						resultDefinitions.id,
						draft.results.map(({ id }) => id)
					),
					ne(resultDefinitions.moduleId, moduleId)
				)
			)
			.limit(1)
	]);
	if (invalidAssessments.length) error(422, 'Identifiant d’évaluation invalide.');
	if (invalidGroups.length || invalidLines.length) error(422, 'Identifiant de critère ou de groupe invalide.');
	if (invalidResults.length) error(422, 'Identifiant de résultat invalide.');
};

const replaceRubricDeadlines = async (
	tx: Store & Pick<Database, 'batch'>,
	moduleId: string,
	contexts: RubricDraft['contexts']
) => {
	if (!contexts.length) return;
	const contextIds = contexts.map(({ id }) => id);
	const saved = await tx.select().from(teachingContexts).where(inArray(teachingContexts.id, contextIds));
	const byId = new Map(saved.map((context) => [context.id, context]));
	for (const { id, expectedRevision } of contexts) {
		const current = byId.get(id);
		if (!current?.classId || current.archivedAt) unavailable();
		if (current.moduleId !== moduleId) error(422, 'Rattachement de classe invalide.');
		if (current.revision !== expectedRevision) conflict();
	}
	const [claimed] = await tx.batch([
		tx
			.update(teachingContexts)
			.set({ revision: sql`${teachingContexts.revision} + 1` })
			.where(
				or(
					...contexts.map(({ id, expectedRevision }) =>
						and(eq(teachingContexts.id, id), eq(teachingContexts.revision, expectedRevision))
					)
				)
			)
			.returning({ id: teachingContexts.id })
	]);
	if (claimed.length !== contexts.length) conflict();
	const rows = contexts.flatMap(({ id, deadlines }) =>
		deadlines.map(({ dueAt, ...deadline }) => ({ ...deadline, contextId: id, moduleId, dueAt: new Date(dueAt) }))
	);
	await runWriteBatches(tx, [
		tx.delete(assessmentDeadlines).where(
			and(
				inArray(assessmentDeadlines.contextId, contextIds),
				sql`(${assessmentDeadlines.contextId}, ${assessmentDeadlines.assessmentId}) not in (
				select json_extract(value, '$[0]'), json_extract(value, '$[1]')
				from json_each(${JSON.stringify(rows.map(({ contextId, assessmentId }) => [contextId, assessmentId]))})
			)`
			)
		),
		...batches(rows).map((batch) =>
			tx
				.insert(assessmentDeadlines)
				.values(batch)
				.onConflictDoUpdate({
					target: [assessmentDeadlines.contextId, assessmentDeadlines.assessmentId],
					set: { dueAt: sql`excluded.due_at`, submissionInstructions: sql`excluded.submission_instructions` }
				})
		)
	]);
};

export async function replaceRubric(
	db: Pick<Database, 'transaction'>,
	moduleId: string,
	value: RubricDraft & { expectedRevision: number },
	delivery: CourseDelivery = 'authorized'
) {
	const draft = validated(rubricUpdateSchema, value);
	return db.transaction(async (transaction) => {
		const tx = batchTransaction(transaction);
		const previous = await getRubricForWrite(tx, moduleId);
		const finishDelivery = await prepareCourseDelivery(tx, moduleId, delivery);
		const numericShape = (assessment: RubricDraft['assessments'][number], rubric: RubricDraft) =>
			JSON.stringify({
				kind: assessment.kind,
				purpose: assessment.purpose,
				quizMaximum: rubric.results.flatMap((result) =>
					result.rule.kind === 'weighted' && result.rule.sectionPoints
						? result.rule.sectionPoints.quizMaxima
								.filter((item) => item.assessmentId === assessment.id)
								.map((item) => item.maxPoints)
						: []
				),
				lines: assessment.lines
					.map((line) => [line.id, line.maxPoints])
					.sort((a, b) => String(a[0]).localeCompare(String(b[0])))
			});
		const previousById = new Map(previous.assessments.map((assessment) => [assessment.id, assessment]));
		const [retired] = await tx.batch([
			tx
				.select({ id: assessments.id })
				.from(assessments)
				.where(and(eq(assessments.moduleId, moduleId), isNotNull(assessments.retiredAt)))
		]);
		const retiredIds = new Set(retired.map(({ id }) => id));
		const changedIds = draft.assessments
			.filter((assessment) => {
				const old = previousById.get(assessment.id);
				// Retirement removes result rules, so a restored assessment needs a fresh review of retained marks.
				return (
					retiredIds.has(assessment.id) || (old && numericShape(old, previous) !== numericShape(assessment, draft))
				);
			})
			.map((assessment) => assessment.id);
		const [affectedCorrections, [claimed]] = await tx.batch([
			tx
				.update(corrections)
				.set({ needsReview: true })
				.where(and(eq(corrections.moduleId, moduleId), inArray(corrections.assessmentId, changedIds))),
			tx
				.update(modules)
				.set({ revision: sql`${modules.revision} + 1` })
				.where(and(eq(modules.id, moduleId), eq(modules.revision, draft.expectedRevision)))
				.returning()
		]);
		if (!claimed) conflict();
		const dossierAssessments = new Set(
			draft.assessments.filter((assessment) => assessment.kind !== 'quiz').map((assessment) => assessment.id)
		);
		if (claimed.studentContent.dossiers?.some(({ assessmentId }) => !dossierAssessments.has(assessmentId))) {
			error(422, 'Détachez le dossier de son évaluation avant de la retirer ou de la transformer en quiz.');
		}
		if (!dossierGroupsMatch(claimed.studentContent, draft.assessments))
			error(422, 'Retirez la présentation publique du groupe avant de le retirer du barème.');
		await checkIdentities(tx, moduleId, draft);
		const now = new Date();
		const activeIds = draft.assessments.map((v) => v.id);
		const groupRows = draft.assessments.flatMap(({ id, groups }) =>
			groups.map((group, position) => ({ ...group, assessmentId: id, position }))
		);
		const lineRows = draft.assessments.flatMap(({ id, lines }) =>
			lines.map((line, position) => ({ ...line, assessmentId: id, position }))
		);
		const retireChildren = (table: typeof rubricGroups | typeof rubricLines, retainedIds: string[]) =>
			tx
				.update(table)
				.set({ retiredAt: now })
				.where(
					and(
						inArray(table.assessmentId, activeIds),
						isNull(table.retiredAt),
						notInArray(table.id, jsonIdSet(retainedIds))
					)
				);
		const assessmentRows = draft.assessments.map(({ id, title, kind, purpose }, position) => ({
			id,
			moduleId,
			title,
			kind,
			purpose,
			position,
			rubricRevision: claimed.revision
		}));
		const resultRows = draft.results.map((result, position) => ({ ...result, moduleId, position }));
		await runWriteBatches(tx, [
			tx
				.update(assessments)
				.set({ retiredAt: now, rubricRevision: claimed.revision })
				.where(
					and(eq(assessments.moduleId, moduleId), isNull(assessments.retiredAt), notInArray(assessments.id, activeIds))
				),
			...batches(assessmentRows).map((rows) =>
				tx
					.insert(assessments)
					.values(rows)
					.onConflictDoUpdate({
						target: assessments.id,
						set: {
							title: sql`excluded.title`,
							kind: sql`excluded.kind`,
							purpose: sql`excluded.purpose`,
							position: sql`excluded.position`,
							retiredAt: null,
							rubricRevision: claimed.revision
						}
					})
			),
			retireChildren(
				rubricLines,
				draft.assessments.flatMap(({ lines }) => lines.map(({ id }) => id))
			),
			retireChildren(
				rubricGroups,
				draft.assessments.flatMap(({ groups }) => groups.map(({ id }) => id))
			),
			...batches(groupRows).map((rows) =>
				tx
					.insert(rubricGroups)
					.values(rows)
					.onConflictDoUpdate({
						target: rubricGroups.id,
						set: { title: sql`excluded.title`, position: sql`excluded.position`, retiredAt: null }
					})
			),
			...batches(lineRows).map((rows) =>
				tx
					.insert(rubricLines)
					.values(rows)
					.onConflictDoUpdate({
						target: rubricLines.id,
						set: {
							groupId: sql`excluded.group_id`,
							label: sql`excluded.label`,
							description: sql`excluded.description`,
							maxPoints: sql`excluded.max_points`,
							position: sql`excluded.position`,
							retiredAt: null
						}
					})
			),
			tx.delete(resultDefinitions).where(
				and(
					eq(resultDefinitions.moduleId, moduleId),
					notInArray(
						resultDefinitions.id,
						resultRows.map(({ id }) => id)
					)
				)
			),
			...batches(resultRows).map((rows) =>
				tx
					.insert(resultDefinitions)
					.values(rows)
					.onConflictDoUpdate({
						target: resultDefinitions.id,
						set: { title: sql`excluded.title`, rule: sql`excluded.rule`, position: sql`excluded.position` }
					})
			)
		]);
		await replaceRubricDeadlines(tx, moduleId, draft.contexts);
		await finishDelivery?.();
		await recordBrowserTeacherActivity(tx, 'save_rubric');
		return {
			...(await getRubricForWrite(tx, moduleId)),
			reviewRequiredCorrections: affectedCorrections.rowsAffected
		};
	});
}

const readRosterGrades = async (
	db: Pick<Store, 'select'>,
	contextId: string,
	roster: Pick<StudentGrading, 'id' | 'name'>[],
	{ activeAssessmentIds, commentStudentId }: { activeAssessmentIds?: string[]; commentStudentId?: string } = {}
): Promise<StudentGrading[]> => {
	if (!roster.length) return [];
	const ids = roster.map((v) => v.id);
	const [records, comments] = await Promise.all([
		db
			.select()
			.from(corrections)
			.where(
				and(
					eq(corrections.contextId, contextId),
					inArray(corrections.studentId, jsonIdSet(ids)),
					activeAssessmentIds ? inArray(corrections.assessmentId, activeAssessmentIds) : undefined
				)
			)
			.orderBy(asc(corrections.assessmentId), asc(corrections.id)),
		activeAssessmentIds
			? []
			: db
					.select()
					.from(semesterComments)
					.where(
						and(
							eq(semesterComments.contextId, contextId),
							commentStudentId
								? eq(semesterComments.studentId, commentStudentId)
								: inArray(semesterComments.studentId, jsonIdSet(ids))
						)
					)
	]);
	const correctionIds = records.map((v) => v.id);
	const allScores = correctionIds.length
		? await db
				.select()
				.from(scores)
				.innerJoin(rubricLines, eq(scores.lineId, rubricLines.id))
				.innerJoin(assessments, eq(scores.assessmentId, assessments.id))
				.where(
					and(
						inArray(scores.correctionId, jsonIdSet(correctionIds)),
						activeAssessmentIds ? and(isNull(rubricLines.retiredAt), isNull(assessments.retiredAt)) : undefined
					)
				)
				.orderBy(asc(scores.assessmentId), asc(scores.lineId))
		: [];
	const commentsByStudent = new Map(comments.map((comment) => [comment.studentId, comment]));
	const members = roster.map(({ id, name }): StudentGrading => {
		const comment = commentsByStudent.get(id);
		return {
			id,
			name,
			corrections: [],
			comment: { revision: comment?.revision ?? 0, content: comment?.content ?? '' },
			retiredScores: []
		};
	});
	const membersById = new Map(members.map((member) => [member.id, member]));
	const correctionsById = new Map<
		string,
		{ member: StudentGrading; correction: StudentGrading['corrections'][number] }
	>();
	for (const {
		id,
		studentId,
		assessmentId,
		revision,
		status,
		submittedAt,
		submissionUrl,
		latenessDecision,
		needsReview
	} of records) {
		const member = membersById.get(studentId)!;
		const correction: StudentGrading['corrections'][number] = {
			assessmentId,
			revision,
			rubricRevision: 1,
			status,
			submittedAt: submittedAt?.toISOString() ?? null,
			submissionUrl,
			latenessDecision,
			needsReview,
			scores: []
		};
		member.corrections.push(correction);
		correctionsById.set(id, { member, correction });
	}
	for (const { score, rubric_line: line, assessment } of allScores) {
		const { member, correction } = correctionsById.get(score.correctionId)!;
		if (line.retiredAt || assessment.retiredAt) {
			member.retiredScores.push({
				assessmentTitle: assessment.title,
				label: line.label,
				points: score.points,
				maxPoints: line.maxPoints
			});
		} else {
			correction.scores.push({ lineId: score.lineId, points: score.points });
		}
	}
	return members;
};

const readClassRoster = (db: Pick<Store, 'select'>, classId: string, frozenContextId?: string) => {
	const roster = db
		.select({
			id: students.id,
			name: frozenContextId ? sql<string>`coalesce(${finalizedStudentGrades.name}, ${students.name})` : students.name
		})
		.from(students);
	return (
		frozenContextId
			? roster.leftJoin(
					finalizedStudentGrades,
					and(eq(finalizedStudentGrades.contextId, frozenContextId), eq(finalizedStudentGrades.studentId, students.id))
				)
			: roster
	)
		.where(eq(students.classId, classId))
		.orderBy(asc(students.position), asc(students.name));
};

const readStudents = async (db: Store, contextId: string, includeArchived = false) => {
	const context = await activeContext(db, contextId, includeArchived);
	const roster = await readClassRoster(db, context.classId!);
	return readRosterGrades(db, contextId, roster);
};

export const getSelectedStudentGrading = async (
	db: Pick<Store, 'select'>,
	contextId: string,
	studentId: string,
	rubricRevision: number
) => {
	const member = await requireRosterEntry(db, contextId, studentId);
	const [student] = await readRosterGrades(db, contextId, [{ id: member.studentId, name: member.name }]);
	for (const correction of student.corrections) correction.rubricRevision = rubricRevision;
	return student;
};

export const getStudentGradeExportData = async (db: Pick<Store, 'select'>, contextId: string, studentId: string) => {
	const member = await requireRosterEntry(db, contextId, studentId);
	if (member.finalizedAt) return readFrozenGrades(db, contextId, studentId);
	const rubric = await getRubric(db, member.moduleId, true, contextId);
	const students = await readRosterGrades(db, contextId, [{ id: member.studentId, name: member.name }], {
		activeAssessmentIds: rubric.assessments.map((assessment) => assessment.id)
	});
	return { contextId, rubric, students };
};

export const gradeGridPageMax = 25;
export const gradeGridPageDefault = 20;

export const getMcpGradeGrid = async (
	db: Store,
	{
		moduleId,
		contextId,
		includeArchived,
		mode,
		limit = gradeGridPageDefault,
		includeRubric,
		cursor
	}: {
		moduleId: string;
		contextId: string;
		includeArchived: boolean;
		mode?: 'summary' | 'page';
		limit?: number;
		includeRubric?: boolean;
		cursor?: string;
	}
) => {
	const [selection] = await db
		.select({
			classId: classes.id,
			classRevision: classes.revision,
			className: teachingContexts.className,
			academicYear: teachingContexts.academicYear,
			contextRevision: teachingContexts.revision,
			moduleTitle: modules.title,
			moduleRevision: modules.revision,
			policyRevision: annualGradePolicies.revision,
			decisionRevision: gradeFinalizations.revision,
			finalizedAt: gradeFinalizations.finalizedAt
		})
		.from(teachingContexts)
		.innerJoin(classes, eq(classes.id, teachingContexts.classId))
		.innerJoin(modules, eq(modules.id, teachingContexts.moduleId))
		.leftJoin(annualGradePolicies, eq(annualGradePolicies.academicYear, teachingContexts.academicYear))
		.leftJoin(gradeFinalizations, eq(gradeFinalizations.contextId, teachingContexts.id))
		.where(
			and(
				eq(teachingContexts.id, contextId),
				eq(modules.id, moduleId),
				includeArchived ? undefined : isNull(teachingContexts.archivedAt)
			)
		);
	if (!selection && cursor) conflict();
	if (!selection) unavailable();

	const rosterClass = eq(students.classId, selection.classId);
	const [{ studentCount }] = await db.select({ studentCount: count() }).from(students).where(rosterClass);
	if (!mode) {
		if (studentCount > 100) throw new McpOperationError(responseTooLarge);
		return { ...(await getGradeGrid(db, moduleId, contextId, includeArchived)) };
	}

	const [gradeChanges, commentChanges] = await Promise.all([
		db
			.select({ revisions: sql<string>`cast(coalesce(sum(${corrections.revision}), 0) as text)` })
			.from(corrections)
			.where(eq(corrections.contextId, contextId)),
		db
			.select({ revisions: sql<string>`cast(coalesce(sum(${semesterComments.revision}), 0) as text)` })
			.from(semesterComments)
			.where(eq(semesterComments.contextId, contextId))
	]);
	// Grade and comment writes advance row revisions. Roster removals advance the class revision.
	const snapshot = await importFingerprint({
		moduleId,
		contextId,
		includeArchived,
		selection,
		studentCount,
		correctionRevisions: gradeChanges[0].revisions,
		commentRevisions: commentChanges[0].revisions
	});

	const [cursorSnapshot, positionText, studentId] = cursor?.split('.') ?? [];
	const position = Number(positionText);
	if (cursor && (cursorSnapshot !== snapshot || !Number.isSafeInteger(position))) conflict();

	const { moduleTitle, moduleRevision, classId, className, academicYear } = selection;
	const frozen = selection.finalizedAt ? await readFrozenGrades(db, contextId, []) : null;
	const summary = {
		module: frozen?.rubric.module ?? { id: moduleId, title: moduleTitle, revision: moduleRevision },
		...(frozen ? { finalization: frozen.finalization } : {}),
		context: {
			id: contextId,
			classId,
			className: frozen?.rubric.contexts[0]?.className ?? className,
			academicYear: frozen?.rubric.contexts[0]?.academicYear ?? academicYear,
			revision: selection.contextRevision
		},
		studentCount,
		snapshot,
		...(includeRubric ? { rubric: frozen?.rubric ?? (await getRubric(db, moduleId, includeArchived, contextId)) } : {})
	};
	if (mode === 'summary') return summary;

	const roster = await db
		.select({ id: students.id, name: students.name, position: students.position })
		.from(students)
		.where(
			and(
				rosterClass,
				cursor
					? or(gt(students.position, position), and(eq(students.position, position), gt(students.id, studentId)))
					: undefined
			)
		)
		.orderBy(asc(students.position), asc(students.id))
		.limit(limit + 1);
	const page = roster.slice(0, limit);
	const members = frozen
		? (
				await readFrozenGrades(
					db,
					contextId,
					page.map((member) => member.id),
					true
				)
			).students
		: await readRosterGrades(db, contextId, page);
	for (const student of members)
		for (const correction of student.corrections) correction.rubricRevision = summary.module.revision;
	const last = page.at(-1);
	const nextCursor = roster.length > limit && last ? `${snapshot}.${last.position}.${last.id}` : null;
	return { ...summary, students: members, nextCursor };
};

export async function getGradeGrid(
	db: Store,
	moduleId?: string,
	contextId?: string,
	includeArchived = false,
	includePrivateComments = true
): Promise<GradeGridData> {
	const [moduleList, contextList] = await Promise.all([
		db.select({ id: modules.id, title: modules.title }).from(modules).orderBy(asc(modules.title)),
		db
			.select({
				id: teachingContexts.id,
				moduleId: teachingContexts.moduleId,
				className: teachingContexts.className,
				academicYear: teachingContexts.academicYear,
				decisionRevision: gradeFinalizations.revision,
				finalizedAt: gradeFinalizations.finalizedAt
			})
			.from(teachingContexts)
			.innerJoin(classes, eq(teachingContexts.classId, classes.id))
			.leftJoin(gradeFinalizations, eq(gradeFinalizations.contextId, teachingContexts.id))
			.where(includeArchived ? undefined : isNull(teachingContexts.archivedAt))
			.orderBy(desc(teachingContexts.academicYear), asc(teachingContexts.className))
	]);
	const contexts = contextList.map(({ id, moduleId, className, academicYear }) => ({
		id,
		moduleId,
		className,
		academicYear
	}));
	const chosen = moduleId
		? moduleList.find((v) => v.id === moduleId)
		: (moduleList.find((v) => contextList.some((c) => c.moduleId === v.id)) ?? moduleList[0]);
	if (moduleId && !chosen) unavailable();
	if (!chosen)
		return {
			modules: moduleList,
			contexts,
			rubric: null,
			contextId: null,
			students: []
		};
	const context = contextId
		? contextList.find((v) => v.id === contextId && v.moduleId === chosen.id)
		: contextList.find((v) => v.moduleId === chosen.id);
	if (contextId && !context) unavailable();
	if (context?.finalizedAt)
		return {
			modules: moduleList,
			contexts,
			...(await readFrozenGrades(db, context.id, undefined, includePrivateComments))
		};
	const rubric = await getRubric(db, chosen.id, includeArchived);
	const members = context ? await readStudents(db, context.id, includeArchived) : [];
	for (const student of members)
		for (const correction of student.corrections) correction.rubricRevision = rubric.module.revision;
	return {
		modules: moduleList,
		contexts,
		rubric,
		contextId: context?.id ?? null,
		students: members,
		...(context?.decisionRevision ? { finalization: { revision: context.decisionRevision, finalizedAt: null } } : {})
	};
}
export const getDetailedCorrection = async (
	db: Store,
	contextId: string,
	studentId: string,
	includeBlockers = false
) => {
	const member = await requireRosterEntry(db, contextId, studentId);
	if (member.archivedAt) unavailable();
	const roster = await readClassRoster(db, member.classId, member.finalizedAt ? contextId : undefined);
	const blockingQueue: { studentId: string; assessmentId: string }[] = [];
	if (member.finalizedAt) {
		const { rubric, finalization, students } = await readFrozenGrades(db, contextId, studentId, true);
		return { rubric, contextId, roster, student: students[0], finalization, blockingQueue };
	}
	const rubric = await getRubric(db, member.moduleId, false, contextId);
	const students = await readRosterGrades(
		db,
		contextId,
		includeBlockers ? roster : [{ id: studentId, name: member.name }],
		{
			commentStudentId: studentId
		}
	);
	const student = students.find((entry) => entry.id === studentId);
	if (!student) unavailable();
	for (const correction of student.corrections) correction.rubricRevision = rubric.module.revision;
	if (includeBlockers) {
		const grid = { rubric, contextId, students };
		for (const { studentId, assessmentId } of blockingCorrectionQueue(grid, gradeExportStatus(grid)))
			blockingQueue.push({ studentId, assessmentId });
	}
	const finalization = member.finalizationRevision
		? { revision: member.finalizationRevision, finalizedAt: null }
		: undefined;
	return { rubric, contextId, roster, student, finalization, blockingQueue };
};
type CorrectionChanges = Pick<CorrectionWrite, 'status' | 'scores' | 'rubricRevision' | 'expectedRevision'> &
	Partial<Pick<CorrectionWrite, 'submissionUrl' | 'submittedAt' | 'latenessDecision'>>;

export const writeCorrection = async (
	tx: Store,
	contextId: string,
	studentId: string,
	assessmentId: string,
	rubric: RubricData,
	changes: CorrectionChanges
) => {
	const member = await requireRosterEntry(tx, contextId, studentId);
	if (member.moduleId !== rubric.module.id) return unavailable();
	if (member.finalizedAt) error(409, 'Rouvrez les résultats finalisés de cette classe avant de modifier les points.');
	if (rubric.module.revision !== changes.rubricRevision) conflict();
	const assessment = rubric.assessments.find((item) => item.id === assessmentId);
	if (!assessment) return unavailable();
	const [existing] = await tx
		.select()
		.from(corrections)
		.where(
			and(
				eq(corrections.contextId, contextId),
				eq(corrections.studentId, studentId),
				eq(corrections.assessmentId, assessmentId)
			)
		);
	if ((existing?.revision ?? 0) !== changes.expectedRevision) conflict();
	const input: CorrectionWrite = {
		submissionUrl: existing?.submissionUrl ?? null,
		submittedAt: existing?.submittedAt?.toISOString() ?? null,
		latenessDecision: existing?.latenessDecision ?? 'automatic',
		...changes
	};
	if (assessment.kind !== 'project' && input.latenessDecision !== 'automatic')
		error(422, 'Les décisions de retard concernent uniquement les projets.');
	const maxima = new Map(assessment.lines.map((line) => [line.id, line.maxPoints]));
	if (input.scores.length !== maxima.size || input.scores.some((score) => !maxima.has(score.lineId)))
		error(422, 'Les critères ne correspondent plus à ce barème.');
	const absent = input.status.startsWith('absent_');
	if (!absent && input.scores.some((score) => score.points !== null && score.points > maxima.get(score.lineId)!))
		error(422, 'Des points dépassent le maximum du critère.');
	if (input.status === 'graded') {
		const deadline = rubric.contexts
			.find((c) => c.id === contextId)
			?.deadlines.find((d) => d.assessmentId === assessmentId);
		const grade = calculateAssessment(
			assessment,
			{ ...input, assessmentId, revision: input.expectedRevision },
			deadline?.dueAt,
			rubric.contexts.find((item) => item.id === contextId)?.latenessPolicy
		);
		if (grade.state !== 'ready')
			error(422, grade.issues[0] ?? 'Complétez cette correction avant de la marquer comme notée.');
	}
	const values = {
		status: input.status,
		needsReview: false,
		submissionUrl: input.submissionUrl,
		submittedAt: input.submittedAt ? new Date(input.submittedAt) : null,
		latenessDecision: input.latenessDecision
	};
	const [claimed] = existing
		? await tx
				.update(corrections)
				.set({ ...values, revision: sql`${corrections.revision} + 1` })
				.where(and(eq(corrections.id, existing.id), eq(corrections.revision, input.expectedRevision)))
				.returning({ id: corrections.id })
		: await tx
				.insert(corrections)
				.values({ ...values, contextId, moduleId: rubric.module.id, studentId, assessmentId })
				.onConflictDoNothing({ target: [corrections.contextId, corrections.studentId, corrections.assessmentId] })
				.returning({ id: corrections.id });
	if (!claimed) return conflict();
	// Disabled absence fields retain the student's previously recorded raw points.
	if (!absent)
		for (const rows of batches(input.scores.map((score) => ({ ...score, assessmentId, correctionId: claimed.id }))))
			await tx
				.insert(scores)
				.values(rows)
				.onConflictDoUpdate({
					target: [scores.correctionId, scores.lineId],
					set: { points: sql`excluded.points` }
				});
	return { id: claimed.id, previous: existing && { status: existing.status, needsReview: existing.needsReview } };
};

const checkGradingRetry = async (
	tx: Store,
	contextId: string,
	studentId: string,
	field: string,
	requestId: string | undefined,
	input: unknown
) => {
	if (!requestId) return null;
	const identity = { contextId, studentId, field };
	const fingerprint = await importFingerprint(input);
	const [last] = await tx
		.select()
		.from(gradingDraftReceipts)
		.where(
			and(
				eq(gradingDraftReceipts.contextId, contextId),
				eq(gradingDraftReceipts.studentId, studentId),
				eq(gradingDraftReceipts.field, field)
			)
		);
	if (last?.requestId === requestId && last.fingerprint !== fingerprint) conflict();
	return {
		replayRevision: last?.requestId === requestId ? last.revision : null,
		acknowledge: (revision: number) =>
			tx
				.insert(gradingDraftReceipts)
				.values({ ...identity, requestId, fingerprint, revision })
				.onConflictDoUpdate({
					target: [gradingDraftReceipts.contextId, gradingDraftReceipts.studentId, gradingDraftReceipts.field],
					set: { requestId, fingerprint, revision }
				})
	};
};

export const saveCorrection = async (
	db: Pick<Database, 'transaction'>,
	contextId: string,
	studentId: string,
	assessmentId: string,
	value: CorrectionWrite,
	recordActivity = true,
	requestId?: string
): Promise<StudentGrading> => {
	const input = validated(correctionWriteSchema, value);
	return db.transaction(async (tx) => {
		const context = await activeContext(tx, contextId);
		const rubric = await getRubric(tx, context.moduleId);
		const retry = await checkGradingRetry(tx, contextId, studentId, assessmentId, requestId, input);
		if (retry?.replayRevision != null) {
			if (rubric.module.revision !== input.rubricRevision) return conflict();
			const latest = await getSelectedStudentGrading(tx, contextId, studentId, rubric.module.revision);
			if (
				latest.corrections.find((item) => item.assessmentId === assessmentId)?.revision !== retry.replayRevision ||
				rubric.module.revision !== input.rubricRevision
			)
				conflict();
			return latest;
		}
		await writeCorrection(tx, contextId, studentId, assessmentId, rubric, input);
		await retry?.acknowledge(input.expectedRevision + 1);
		if (recordActivity) await recordTeacherActivity(tx, 'save_correction');
		return getSelectedStudentGrading(tx, contextId, studentId, rubric.module.revision);
	});
};
export async function saveSemesterComment(
	db: Pick<Database, 'transaction'>,
	contextId: string,
	studentId: string,
	value: { expectedRevision: number; content: string },
	recordActivity = true,
	requestId?: string
) {
	const input = validated(semesterCommentWriteSchema, value);
	return db.transaction(async (tx) => {
		await activeContext(tx, contextId);
		await requireRosterEntry(tx, contextId, studentId);
		const [existing] = await tx
			.select()
			.from(semesterComments)
			.where(and(eq(semesterComments.contextId, contextId), eq(semesterComments.studentId, studentId)));
		const retry = await checkGradingRetry(tx, contextId, studentId, 'comment', requestId, input);
		if (retry?.replayRevision != null) {
			if (existing?.revision !== retry.replayRevision) return conflict();
			return { content: existing.content, revision: existing.revision };
		}
		if ((existing?.revision ?? 0) !== input.expectedRevision) conflict();
		if (!existing) await tx.insert(semesterComments).values({ contextId, studentId, content: input.content });
		else {
			const changed = await tx
				.update(semesterComments)
				.set({ content: input.content, revision: sql`${semesterComments.revision} + 1` })
				.where(and(eq(semesterComments.id, existing.id), eq(semesterComments.revision, input.expectedRevision)))
				.returning();
			if (!changed.length) conflict();
		}
		await retry?.acknowledge(input.expectedRevision + 1);
		if (recordActivity) await recordTeacherActivity(tx, 'save_semester_comment');
		return { content: input.content, revision: input.expectedRevision + 1 };
	});
}
