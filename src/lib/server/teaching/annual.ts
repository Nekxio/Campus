import { copyCourseQuizzes } from './quiz-library.js';
import type { BatchItem } from 'drizzle-orm/batch';
import { carryPublicCourse } from './publications.js';
import { recordTeacherActivity, teacherActivityCompletion } from '../mcp/activity.js';
import type { ApprovalGuard } from '../mcp/confirmation.js';
import { reviewAnnualAction } from '../mcp/teaching-impact.js';
import { error } from '@sveltejs/kit';
import { and, asc, eq, exists, inArray, or, sql, isNull, ne, type SQLWrapper } from 'drizzle-orm';
import { batchTransaction, type Database } from '../db/index.js';
import { batches, jsonIdSet, runWriteBatches } from '../db/batches.js';
import { advanceQuizRoomCleanup, type QuizRoomCleanup } from '../quizzes/cleanup.js';
import * as t from '../db/schema.js';
import { academicYearSchema, preparationReferences } from '../../domain/contracts.js';
import {
	annualActionSchema,
	type AnnualAction,
	type AnnualCounts,
	type AnnualPreview,
	type AnnualReceipt,
	type AnnualHistory
} from '../../domain/annual.js';
import { getGradeGrid } from './grading.js';
import { projectFrozenGrades, requireFrozenGradeState } from './grade-finalization-read.js';
import type { GradeGridData } from '../../domain/grading.js';
import { gradeExportStatus } from '../../domain/grade-export.js';
import { importFingerprint } from '../../domain/module-import.js';
import { requireActiveYear } from './annual-access.js';

type Store = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;
export type AnnualQuizCleanup = {
	purgeQuizRun?: QuizRoomCleanup;
};
const emptyCounts = (): AnnualCounts => ({
	classes: 0,
	students: 0,
	corrections: 0,
	scores: 0,
	comments: 0,
	proposals: 0,
	decisions: 0
});
export function annualYear(value: string | undefined) {
	const parsed = academicYearSchema.safeParse(value);
	if (!parsed.success) error(404, 'Année scolaire introuvable.');
	return parsed.data;
}
const conflict = () =>
	error(409, 'Le dossier annuel a changé. Actualisez-le, vérifiez le récapitulatif puis confirmez à nouveau.');
async function hash(value: unknown) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
type BatchStore = Store & Pick<Database, 'batch'>;
type AnnualSnapshot = Awaited<ReturnType<typeof snapshot>>;
const calendarSnapshot = async (db: BatchStore, teacherId: string, academicYear: string) => {
	const mappings = await db
		.select({ mapping: t.calendarMappings })
		.from(t.calendarMappings)
		.innerJoin(t.teachingContexts, eq(t.teachingContexts.id, t.calendarMappings.contextId))
		.where(and(eq(t.calendarMappings.teacherId, teacherId), eq(t.teachingContexts.academicYear, academicYear)))
		.orderBy(asc(t.calendarMappings.id));
	// Keep the empty pre-migration token shape. The teacher-wide feed is never part of a year's purge.
	return { subscription: null, mappings: mappings.map(({ mapping }) => mapping), importedLessons: [] };
};

const snapshot = async (db: BatchStore, academicYear: string, teacherId: string) => {
	const annualClass = eq(t.classes.academicYear, academicYear);
	const classScope = db.select({ id: t.classes.id }).from(t.classes).where(annualClass);
	const annualContext = or(
		eq(t.teachingContexts.academicYear, academicYear),
		inArray(t.teachingContexts.classId, classScope)
	);
	const contextScope = db.select({ id: t.teachingContexts.id }).from(t.teachingContexts).where(annualContext);
	const moduleScope = db.select({ id: t.teachingContexts.moduleId }).from(t.teachingContexts).where(annualContext);
	const [[state], classRows, contexts, members] = await db.batch([
		db.select().from(t.academicYears).where(eq(t.academicYears.academicYear, academicYear)),
		db.select().from(t.classes).where(annualClass).orderBy(asc(t.classes.id)),
		db.select().from(t.teachingContexts).where(annualContext).orderBy(asc(t.teachingContexts.id)),
		db.select().from(t.students).where(inArray(t.students.classId, classScope)).orderBy(asc(t.students.id))
	]);
	// An inconsistent legacy association must never broaden a destructive year scope silently.
	const classIds = new Set(classRows.map(({ id }) => id));
	for (const context of contexts) {
		if (context.academicYear !== academicYear || (context.classId && !classIds.has(context.classId))) conflict();
	}
	// Include student-owned records even if a legacy record referenced another context.
	const ownedStudents = db
		.select({ id: t.students.id })
		.from(t.students)
		.where(inArray(t.students.classId, classScope));
	const annualCorrection = or(
		inArray(t.corrections.studentId, ownedStudents),
		inArray(t.corrections.contextId, contextScope)
	);
	const selectedCorrections = db.select({ id: t.corrections.id }).from(t.corrections).where(annualCorrection);
	const annualProposal = or(
		inArray(t.correctionProposals.studentId, ownedStudents),
		inArray(t.correctionProposals.contextId, contextScope)
	);
	const selectedProposals = db
		.select({ id: t.correctionProposals.id })
		.from(t.correctionProposals)
		.where(annualProposal);
	const selectedSchedules = db
		.select({ id: t.oralSchedules.id })
		.from(t.oralSchedules)
		.where(inArray(t.oralSchedules.contextId, contextScope));
	const selectedSessions = db
		.select({ id: t.oralSessions.id })
		.from(t.oralSessions)
		.where(inArray(t.oralSessions.scheduleId, selectedSchedules));
	const selectedSlots = db
		.select({ id: t.oralSlots.id })
		.from(t.oralSlots)
		.where(inArray(t.oralSlots.sessionId, selectedSessions));
	const [
		correctionRows,
		points,
		comments,
		proposals,
		decisions,
		oralSchedules,
		oralSessions,
		oralSlots,
		oralMembers,
		oralObservations,
		oralReceipts
	] = await db.batch([
		db.select().from(t.corrections).where(annualCorrection).orderBy(asc(t.corrections.id)),
		db.select().from(t.scores).where(inArray(t.scores.correctionId, selectedCorrections)).orderBy(asc(t.scores.id)),
		db
			.select()
			.from(t.semesterComments)
			.where(
				or(inArray(t.semesterComments.studentId, ownedStudents), inArray(t.semesterComments.contextId, contextScope))
			)
			.orderBy(asc(t.semesterComments.id)),
		db.select().from(t.correctionProposals).where(annualProposal).orderBy(asc(t.correctionProposals.id)),
		db
			.select()
			.from(t.proposalDecisions)
			.where(inArray(t.proposalDecisions.proposalId, selectedProposals))
			.orderBy(asc(t.proposalDecisions.id)),
		db
			.select()
			.from(t.oralSchedules)
			.where(inArray(t.oralSchedules.contextId, contextScope))
			.orderBy(asc(t.oralSchedules.id)),
		db
			.select()
			.from(t.oralSessions)
			.where(inArray(t.oralSessions.scheduleId, selectedSchedules))
			.orderBy(asc(t.oralSessions.id)),
		db.select().from(t.oralSlots).where(inArray(t.oralSlots.sessionId, selectedSessions)).orderBy(asc(t.oralSlots.id)),
		db
			.select()
			.from(t.oralSlotMembers)
			.where(or(inArray(t.oralSlotMembers.slotId, selectedSlots), inArray(t.oralSlotMembers.studentId, ownedStudents)))
			.orderBy(asc(t.oralSlotMembers.slotId), asc(t.oralSlotMembers.studentId)),
		db
			.select()
			.from(t.oralObservations)
			.where(inArray(t.oralObservations.correctionId, selectedCorrections))
			.orderBy(asc(t.oralObservations.correctionId)),
		db
			.select()
			.from(t.oralReceipts)
			.where(inArray(t.oralReceipts.contextId, contextScope))
			.orderBy(asc(t.oralReceipts.teacherId), asc(t.oralReceipts.requestId))
	]);
	const selectedAssessments = db
		.select({ id: t.assessments.id })
		.from(t.assessments)
		.where(inArray(t.assessments.moduleId, moduleScope));
	const [
		moduleRows,
		resources,
		assessments,
		groups,
		lines,
		results,
		lessons,
		deadlines,
		publications,
		quizRuns,
		publicModuleLinks,
		publicClassLinks
	] = await db.batch([
		db.select().from(t.modules).where(inArray(t.modules.id, moduleScope)).orderBy(asc(t.modules.id)),
		db.select().from(t.resources).where(inArray(t.resources.moduleId, moduleScope)).orderBy(asc(t.resources.id)),
		db.select().from(t.assessments).where(inArray(t.assessments.moduleId, moduleScope)).orderBy(asc(t.assessments.id)),
		db
			.select()
			.from(t.rubricGroups)
			.where(inArray(t.rubricGroups.assessmentId, selectedAssessments))
			.orderBy(asc(t.rubricGroups.id)),
		db
			.select()
			.from(t.rubricLines)
			.where(inArray(t.rubricLines.assessmentId, selectedAssessments))
			.orderBy(asc(t.rubricLines.id)),
		db
			.select()
			.from(t.resultDefinitions)
			.where(inArray(t.resultDefinitions.moduleId, moduleScope))
			.orderBy(asc(t.resultDefinitions.id)),
		db.select().from(t.lessons).where(inArray(t.lessons.contextId, contextScope)).orderBy(asc(t.lessons.id)),
		db
			.select()
			.from(t.assessmentDeadlines)
			.where(inArray(t.assessmentDeadlines.contextId, contextScope))
			.orderBy(asc(t.assessmentDeadlines.id)),
		db
			.select()
			.from(t.modulePublications)
			.where(inArray(t.modulePublications.contextId, contextScope))
			.orderBy(asc(t.modulePublications.id)),
		db.select().from(t.quizRuns).where(inArray(t.quizRuns.contextId, contextScope)).orderBy(asc(t.quizRuns.id)),
		db
			.select()
			.from(t.publicModuleLinks)
			.where(inArray(t.publicModuleLinks.moduleId, moduleScope))
			.orderBy(asc(t.publicModuleLinks.id)),
		db
			.select()
			.from(t.publicClassLinks)
			.where(inArray(t.publicClassLinks.classId, classScope))
			.orderBy(asc(t.publicClassLinks.id))
	]);
	// Keep the same property and row order for previously issued review tokens.
	const [finalizations, [policy], previousPublications, quizSources] = await db.batch([
		db
			.select()
			.from(t.gradeFinalizations)
			.where(inArray(t.gradeFinalizations.contextId, contextScope))
			.orderBy(asc(t.gradeFinalizations.contextId)),
		db.select().from(t.annualGradePolicies).where(eq(t.annualGradePolicies.academicYear, academicYear)),
		db
			.select()
			.from(t.modulePublications)
			.where(
				inArray(
					t.modulePublications.contextId,
					db
						.select({ id: t.publicModuleLinks.publishedContextId })
						.from(t.publicModuleLinks)
						.where(
							and(
								inArray(t.publicModuleLinks.contextId, contextScope),
								ne(t.publicModuleLinks.contextId, t.publicModuleLinks.publishedContextId)
							)
						)
				)
			)
			.orderBy(asc(t.modulePublications.id)),
		db
			.select({ id: t.quizDrafts.id, contextId: t.quizDrafts.contextId, revision: t.quizDrafts.revision })
			.from(t.quizDrafts)
			.where(inArray(t.quizDrafts.contextId, contextScope))
			.orderBy(asc(t.quizDrafts.id))
	]);
	const source = {
		...(quizSources.length ? { quizSources } : {}),
		...(finalizations.length ? { finalizations } : {}),
		...(policy ? { policy } : {}),
		...(previousPublications.length ? { previousPublications } : {}),
		calendar: await calendarSnapshot(db, teacherId, academicYear),
		oral: {
			schedules: oralSchedules,
			sessions: oralSessions,
			slots: oralSlots,
			members: oralMembers,
			observations: oralObservations,
			receipts: oralReceipts
		},
		state: state ?? null,
		classRows,
		contexts,
		members,
		correctionRows,
		points,
		comments,
		proposals,
		decisions,
		moduleRows,
		resources,
		assessments,
		groups,
		lines,
		results,
		lessons,
		deadlines,
		publications,
		quizRuns,
		publicModuleLinks,
		publicClassLinks
	};
	// Omit the defaults added by migration 0020 so unchanged snapshots keep their review tokens.
	const token = await hash({
		...source,
		moduleRows: moduleRows.map((row) => ({
			...row,
			reader: JSON.stringify(row.reader) === '{}' ? undefined : row.reader
		})),
		publications: publications.map((row) => ({
			...row,
			legacyReader: row.legacyReader ?? undefined,
			continuous: row.continuous || undefined,
			previousSnapshot: row.previousSnapshot ?? undefined
		}))
	});
	return { ...source, token };
};
const requireClosedAnnualQuizzes = (source: AnnualSnapshot, action: AnnualAction['action']) => {
	if (action === 'reopen') return;
	if (source.quizRuns.some((run) => run.status !== 'closed'))
		error(409, 'Clôturez tous les quiz de cette année avant de l’archiver ou de la clôturer.');
};
const validateAnnualQuizCleanup = async (db: Store, source: AnnualSnapshot, cleanup?: AnnualQuizCleanup) => {
	const runIds = new Set(source.quizRuns.map((run) => run.id));
	if (!runIds.size) return;
	const dependents = await db
		.select({ id: t.quizRuns.id })
		.from(t.quizRuns)
		.where(inArray(t.quizRuns.sourceRunId, jsonIdSet([...runIds])));
	if (dependents.some((run) => !runIds.has(run.id)))
		error(409, 'Un rattrapage dépend de cette année dans un autre dossier. Aucun quiz n’a été supprimé.');
	if (!cleanup?.purgeQuizRun)
		error(409, 'Le service de nettoyage des salles de quiz doit être disponible pour clôturer l’année.');
};
const annualPurgeReceipt = (teacherId: string, academicYear: string) =>
	and(
		eq(t.annualReceipts.teacherId, teacherId),
		sql`json_extract(${t.annualReceipts.receipt}, '$.academicYear') = ${academicYear}`,
		sql`json_extract(${t.annualReceipts.receipt}, '$.action') = 'purge'`
	);

const quizCleanupPendingMessage =
	'La clôture est enregistrée. Reprenez le nettoyage des salles de quiz dans le dossier annuel.';

type CleanupRecord = Pick<typeof t.annualReceipts.$inferSelect, 'requestId' | 'pendingQuizRunIds'>;

const finishAnnualQuizCleanup = async (
	db: Pick<Database, 'select' | 'update' | 'batch'>,
	teacherId: string,
	academicYear: string,
	record: CleanupRecord,
	cleanup?: AnnualQuizCleanup
) => {
	if (!record.pendingQuizRunIds.length) return 0;
	if (!cleanup?.purgeQuizRun) error(503, quizCleanupPendingMessage);
	const scope = and(eq(t.annualReceipts.teacherId, teacherId), eq(t.annualReceipts.requestId, record.requestId));
	const pending = t.annualReceipts.pendingQuizRunIds;
	const replayHash = await importFingerprint(record.requestId);
	const cleared = db
		.select({ requestId: t.annualReceipts.requestId })
		.from(t.annualReceipts)
		.where(and(scope, sql`json_array_length(${pending}) = 0`));
	return advanceQuizRoomCleanup(record.pendingQuizRunIds, cleanup.purgeQuizRun, async (runId) => {
		const erasure = t.studentErasures;
		const erasureScope = and(
			inArray(
				erasure.classId,
				db.select({ id: t.classes.id }).from(t.classes).where(eq(t.classes.academicYear, academicYear))
			),
			sql`exists (select 1 from json_each(${erasure.pendingRoomIds}) where value = ${runId})`
		);
		const remainingRooms = sql`(select json_group_array(value) from json_each(${erasure.pendingRoomIds}) where value <> ${runId})`;
		const affected = await db
			.select({ target: erasure.target, fingerprint: erasure.commandFingerprint })
			.from(erasure)
			.where(erasureScope);
		const activities = await Promise.all(
			affected.map(async ({ target, fingerprint }) => ({
				target,
				replayHash: await importFingerprint(fingerprint)
			}))
		);
		const completedActivities = activities.map(({ target, replayHash }) =>
			teacherActivityCompletion(
				db,
				teacherId,
				'delete_student',
				replayHash,
				exists(
					db
						.select({ target: erasure.target })
						.from(erasure)
						.where(and(eq(erasure.target, target), isNull(erasure.pendingParticipantId)))
				)
			)
		);
		const [[changed]] = await db.batch([
			db
				.update(t.annualReceipts)
				.set({
					pendingQuizRunIds: sql`(select json_group_array(value) from json_each(${pending}) where value <> ${runId})`
				})
				.where(and(scope, sql`exists (select 1 from json_each(${pending}) where value = ${runId})`))
				.returning({ pendingQuizRunIds: pending }),
			db
				.update(erasure)
				.set({
					pendingRoomIds: remainingRooms,
					pendingParticipantId: sql`case when json_array_length(${remainingRooms}) = 0 then null else ${erasure.pendingParticipantId} end`
				})
				.where(erasureScope),
			teacherActivityCompletion(db, teacherId, 'decide_annual_year', replayHash, exists(cleared)),
			...completedActivities
		]);
		if (changed) return changed.pendingQuizRunIds;
		// A concurrent retry may have acknowledged this room while the RPC was in flight.
		const [current] = await db.select({ pendingQuizRunIds: pending }).from(t.annualReceipts).where(scope);
		if (!current) error(503, quizCleanupPendingMessage);
		return current.pendingQuizRunIds;
	});
};

export const resumeAnnualQuizCleanup = async (
	db: Pick<Database, 'select' | 'update' | 'batch'>,
	teacherId: string,
	academicYear: string,
	cleanup?: AnnualQuizCleanup
) => {
	const [record] = await db
		.select({ requestId: t.annualReceipts.requestId, pendingQuizRunIds: t.annualReceipts.pendingQuizRunIds })
		.from(t.annualReceipts)
		.where(annualPurgeReceipt(teacherId, annualYear(academicYear)))
		.limit(1);
	if (!record) error(404, 'Aucune clôture enregistrée pour cette année.');
	return { remaining: await finishAnnualQuizCleanup(db, teacherId, academicYear, record, cleanup) };
};

// Project the already consistent snapshot once, instead of rereading every module's entire roster.
function snapshotGrid(
	source: AnnualSnapshot,
	context: Awaited<ReturnType<typeof snapshot>>['contexts'][number]
): GradeGridData {
	const module = source.moduleRows.find((row) => row.id === context.moduleId)!;
	const assessments = source.assessments
		.filter((row) => row.moduleId === module.id && !row.retiredAt)
		.sort((a, b) => a.position - b.position);
	const active = new Set(assessments.map((row) => row.id));
	return {
		modules: [{ id: module.id, title: module.title }],
		contexts: [
			{
				id: context.id,
				moduleId: module.id,
				className: context.className,
				academicYear: context.academicYear
			}
		],
		contextId: context.id,
		rubric: {
			module: { id: module.id, title: module.title, revision: module.revision },
			assessments: assessments.map(({ id, title, kind, purpose }) => ({
				id,
				title,
				kind,
				purpose,
				groups: source.groups
					.filter((row) => row.assessmentId === id && !row.retiredAt)
					.sort((a, b) => a.position - b.position)
					.map(({ id, title }) => ({ id, title })),
				lines: source.lines
					.filter((row) => row.assessmentId === id && !row.retiredAt)
					.sort((a, b) => a.position - b.position)
					.map(({ id, groupId, label, description, maxPoints }) => ({
						id,
						groupId,
						label,
						description,
						maxPoints
					}))
			})),
			results: source.results
				.filter((row) => row.moduleId === module.id)
				.sort((a, b) => a.position - b.position)
				.map(({ id, title, rule }) => ({ id, title, rule })),
			contexts: [
				{
					id: context.id,
					classId: context.classId,
					className: context.className,
					academicYear: context.academicYear,
					expectedRevision: context.revision,
					...(source.policy ? { latenessPolicy: { ...source.policy.policy, revision: source.policy.revision } } : {}),
					deadlines: source.deadlines
						.filter((row) => row.contextId === context.id && active.has(row.assessmentId))
						.map(({ assessmentId, dueAt, submissionInstructions }) => ({
							assessmentId,
							dueAt: dueAt.toISOString(),
							submissionInstructions
						}))
				}
			]
		},
		students: source.members
			.filter((row) => row.classId === context.classId)
			.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
			.map((student) => {
				const records = source.correctionRows.filter(
					(row) => row.contextId === context.id && row.studentId === student.id
				);
				const comment = source.comments.find((row) => row.contextId === context.id && row.studentId === student.id);
				return {
					id: student.id,
					name: student.name,
					corrections: records.map((row) => ({
						assessmentId: row.assessmentId,
						revision: row.revision,
						rubricRevision: module.revision,
						status: row.status,
						needsReview: row.needsReview,
						submittedAt: row.submittedAt?.toISOString() ?? null,
						submissionUrl: row.submissionUrl,
						latenessDecision: row.latenessDecision,
						scores: source.points
							.filter(
								(point) =>
									point.correctionId === row.id &&
									source.lines.some(
										(line) => line.id === point.lineId && !line.retiredAt && active.has(line.assessmentId)
									)
							)
							.map(({ lineId, points }) => ({ lineId, points }))
					})),
					comment: { revision: comment?.revision ?? 0, content: comment?.content ?? '' },
					retiredScores: []
				};
			})
	};
}
async function preview(db: BatchStore, academicYear: string, teacherId: string): Promise<AnnualPreview> {
	const source = await snapshot(db, academicYear, teacherId);
	const [cleanup] = source.state?.purgedAt
		? await db
				.select({ pending: sql<number>`json_array_length(${t.annualReceipts.pendingQuizRunIds})` })
				.from(t.annualReceipts)
				.where(annualPurgeReceipt(teacherId, academicYear))
				.limit(1)
		: [];
	const rosters = Map.groupBy(source.members, (student) => student.classId);
	const frozenContexts = new Map(
		(source.state?.purgedAt ? [] : (source.finalizations ?? []))
			.filter((row) => row.finalizedAt)
			.map((row) => [row.contextId, row])
	);
	const frozenGrades = frozenContexts.size
		? await db
				.select()
				.from(t.finalizedStudentGrades)
				.where(inArray(t.finalizedStudentGrades.contextId, jsonIdSet([...frozenContexts.keys()])))
		: [];
	const frozenGradesByContext = Map.groupBy(frozenGrades, (grade) => grade.contextId);
	const contexts: AnnualPreview['contexts'] = [];
	for (const context of source.contexts) {
		const retained =
			!source.state?.purgedAt && !!context.classId && source.classRows.some((row) => row.id === context.classId);
		const frozen = frozenContexts.get(context.id);
		const gradesByStudent = new Map(frozenGradesByContext.get(context.id)?.map((grade) => [grade.studentId, grade]));
		const status = retained
			? gradeExportStatus(
					frozen
						? projectFrozenGrades(
								requireFrozenGradeState(frozen),
								(rosters.get(context.classId!) ?? []).map(({ id, name }) => ({
									id,
									name,
									snapshot: gradesByStudent.get(id) ?? null
								}))
							)
						: snapshotGrid(source, context)
				)
			: {
					ready: false,
					reason: 'Données étudiantes supprimées : aucun PDF ne peut être régénéré.',
					complete: 0,
					total: 0
				};
		contexts.push({
			id: context.id,
			moduleId: context.moduleId,
			moduleTitle: source.moduleRows.find((row) => row.id === context.moduleId)!.title,
			className: context.className,
			archived: !!context.archivedAt,
			rosterRetained: retained,
			pdf: {
				ready: status.ready,
				reason: status.reason,
				complete: status.complete,
				total: status.total
			}
		});
	}
	return {
		academicYear,
		status: source.state?.purgedAt ? 'purged' : source.state?.archivedAt ? 'archived' : 'active',
		reviewToken: source.token,
		quizCleanupPending: cleanup?.pending ?? 0,
		classes: source.classRows.map((row) => ({
			id: row.id,
			name: row.name,
			studentCount: rosters.get(row.id)?.length ?? 0
		})),
		removed: {
			classes: 0,
			students: source.members.length,
			corrections: source.correctionRows.length,
			scores: source.points.length,
			comments: source.comments.length,
			proposals: source.proposals.length,
			decisions: source.decisions.length
		},
		calendarCleanup: { connection: false, lessons: 0, otherYearLessons: 0 },
		preserved: {
			modules: source.moduleRows.length,
			contexts: source.contexts.length,
			lessons: source.lessons.length,
			deadlines: source.deadlines.length,
			publications: source.publications.filter((row) => !row.unpublishedAt).length
		},
		contexts
	};
}
export const getAnnualData = async (db: Pick<Database, 'transaction'>, teacherId: string, selectedYear?: string) => {
	return db.transaction(async (transaction) => {
		const tx = batchTransaction(transaction);
		const [classes, contexts, states] = await tx.batch([
			tx.select({ year: t.classes.academicYear }).from(t.classes),
			tx.select({ year: t.teachingContexts.academicYear }).from(t.teachingContexts),
			tx.select({ year: t.academicYears.academicYear }).from(t.academicYears)
		]);
		const years = [...new Set([...classes, ...contexts, ...states].map((row) => row.year))].sort().reverse();
		if (selectedYear && !years.includes(selectedYear)) error(404, 'Cette année n’est plus disponible.');
		return { years, selected: selectedYear ? await preview(tx, annualYear(selectedYear), teacherId) : null };
	});
};
const newLinkTarget = (column: SQLWrapper, updates: readonly [string, string][]) =>
	sql<string>`case ${column} ${sql.join(
		updates.map(([oldId, newId]) => sql`when ${oldId} then ${newId}`),
		sql` `
	)} end`;

const annualPurgeStatements = async (
	tx: BatchStore,
	source: AnnualSnapshot,
	teacherId: string,
	input: AnnualAction,
	now: Date,
	quizCleanup?: AnnualQuizCleanup
) => {
	const choices = new Map((input.moduleChoices ?? []).map(({ moduleId, decision }) => [moduleId, decision]));
	if (
		choices.size !== (input.moduleChoices?.length ?? 0) ||
		choices.size !== source.moduleRows.length ||
		source.moduleRows.some(({ id }) => !choices.has(id))
	)
		error(422, 'Choisissez explicitement Reprendre ou Mettre de côté pour chaque module.');
	const linkedContexts = new Map<string, typeof t.teachingContexts.$inferSelect & { classId: string }>();
	for (const context of source.contexts) {
		if (!context.classId) continue;
		if (linkedContexts.has(context.moduleId))
			error(422, 'Un ancien module est partagé entre plusieurs classes. Isolez les copies avant de clôturer.');
		linkedContexts.set(context.moduleId, { ...context, classId: context.classId });
	}
	const nextYear = input.nextAcademicYear;
	if (nextYear) await requireActiveYear(tx, nextYear);
	const contexts = jsonIdSet(source.contexts.map(({ id }) => id));
	const modules = jsonIdSet(source.moduleRows.map(({ id }) => id));
	const [otherActive, targetClasses, contextLinks] = await tx.batch([
		tx
			.select({ moduleId: t.teachingContexts.moduleId })
			.from(t.teachingContexts)
			.where(
				and(
					inArray(t.teachingContexts.moduleId, modules),
					ne(t.teachingContexts.academicYear, input.academicYear),
					isNull(t.teachingContexts.archivedAt)
				)
			),
		tx
			.select({ name: t.classes.name })
			.from(t.classes)
			.where(eq(t.classes.academicYear, nextYear ?? '')),
		tx.select().from(t.publicModuleLinks).where(inArray(t.publicModuleLinks.contextId, contexts))
	]);
	const occupiedModules = new Set(otherActive.map(({ moduleId }) => moduleId));
	const continuedModules = [...choices].flatMap(([moduleId, choice]) => (choice === 'continue' ? [moduleId] : []));
	const continuedContexts = continuedModules.map((moduleId) => {
		const context = linkedContexts.get(moduleId);
		if (!context) error(422, 'Ce module ne possède plus de classe à reprendre.');
		if (occupiedModules.has(moduleId))
			error(422, 'Un ancien module possède une autre classe active : créez une copie indépendante avant la reprise.');
		return context;
	});
	await validateAnnualQuizCleanup(tx, source, quizCleanup);
	const names = new Set(targetClasses.map(({ name }) => name.toLocaleLowerCase('fr')));
	const continuedClasses = new Map<string, typeof t.classes.$inferInsert & { id: string }>();
	for (const { id, name } of source.classRows) {
		if (!nextYear) continue;
		const normalized = name.toLocaleLowerCase('fr');
		if (names.has(normalized))
			error(
				409,
				'Une classe de même nom existe déjà dans l’année de reprise. Aucun rapprochement automatique n’est effectué.'
			);
		names.add(normalized);
		continuedClasses.set(id, { id: crypto.randomUUID(), name, academicYear: nextYear });
	}
	const classLinks = new Map(source.publicClassLinks.map(({ classId, id }) => [classId, id]));
	const newClassLinks = source.classRows.flatMap(({ id }) => (classLinks.has(id) ? [] : [{ id, classId: id }]));
	const classMoves = [...continuedClasses].map(([oldId, row]): [string, string] => [
		classLinks.get(oldId) ?? oldId,
		row.id
	]);
	const nextContexts = new Map(
		continuedContexts.map((context) => {
			const nextClass = continuedClasses.get(context.classId);
			if (!nextClass) error(422, 'Ce module ne possède plus de classe à reprendre.');
			return [
				context.id,
				{
					id: crypto.randomUUID(),
					moduleId: context.moduleId,
					classId: nextClass.id,
					className: context.className,
					academicYear: nextClass.academicYear
				}
			] as const;
		})
	);
	const contextMoves = [...nextContexts].map(([oldId, row]): [string, string] => [oldId, row.id]);
	const existingLinks = new Map(contextLinks.map((link) => [link.contextId, link]));
	const publications = new Map(
		[...source.publications, ...(source.previousPublications ?? [])].map((publication) => [
			publication.contextId,
			publication
		])
	);
	const newContextLinks = source.contexts.flatMap(({ id, moduleId }) => {
		if (existingLinks.has(id)) return [];
		const publication = publications.get(id);
		return [
			{
				id,
				moduleId,
				contextId: id,
				publishedContextId: publication ? id : null,
				enabled: !!publication && !publication.unpublishedAt
			}
		];
	});
	const carried = [...nextContexts].flatMap(([oldId, context]) => {
		const link = existingLinks.get(oldId);
		if (link && !link.enabled) return [];
		const previous = publications.get(link?.publishedContextId ?? oldId);
		if (!previous || previous.unpublishedAt) return [];
		const snapshot = carryPublicCourse(previous, link?.id ?? oldId, context.academicYear, context.className);
		return snapshot
			? [
					{
						contextId: context.id,
						snapshot,
						sourceRevision: previous.sourceRevision,
						publishedAt: now,
						sourceClassRevision: 1,
						sourceContextRevision: 1,
						continuous: previous.continuous
					}
				]
			: [];
	});
	const pausedContexts = source.contexts.flatMap(({ id, moduleId }) => {
		const link = existingLinks.get(id);
		return choices.get(moduleId) === 'pause' && (!link || link.moduleId === moduleId) ? [id] : [];
	});
	const pausedModules = [...choices].flatMap(([moduleId, choice]) =>
		choice === 'pause' && !occupiedModules.has(moduleId) ? [moduleId] : []
	);
	const statements: BatchItem<'sqlite'>[] = [
		...batches([...continuedClasses.values()]).map((rows) => tx.insert(t.classes).values(rows)),
		...batches(newClassLinks).map((rows) => tx.insert(t.publicClassLinks).values(rows)),
		...batches(classMoves).map((rows) =>
			tx
				.update(t.publicClassLinks)
				.set({ classId: newLinkTarget(t.publicClassLinks.id, rows) })
				.where(
					inArray(
						t.publicClassLinks.id,
						rows.map(([id]) => id)
					)
				)
		),
		...batches([...nextContexts.values()]).map((rows) => tx.insert(t.teachingContexts).values(rows)),
		...batches(newContextLinks).map((rows) => tx.insert(t.publicModuleLinks).values(rows)),
		...batches(carried).map((rows) => tx.insert(t.modulePublications).values(rows)),
		...batches(contextMoves).map((rows) =>
			tx
				.update(t.publicModuleLinks)
				.set({ contextId: newLinkTarget(t.publicModuleLinks.contextId, rows) })
				.where(
					inArray(
						t.publicModuleLinks.contextId,
						rows.map(([id]) => id)
					)
				)
		),
		tx
			.update(t.publicModuleLinks)
			.set({ enabled: false, publishedContextId: null })
			.where(inArray(t.publicModuleLinks.contextId, jsonIdSet([...nextContexts.values()].map(({ id }) => id)))),
		tx
			.update(t.publicModuleLinks)
			.set({ enabled: true, publishedContextId: sql`${t.publicModuleLinks.contextId}` })
			.where(inArray(t.publicModuleLinks.contextId, jsonIdSet(carried.map(({ contextId }) => contextId)))),
		tx
			.update(t.modules)
			.set({
				pausedAt: null,
				needsReview: true,
				agentChanges: ['Nouvelle promotion. Vérifiez le calendrier et les échéances de cette année.']
			})
			.where(inArray(t.modules.id, jsonIdSet(continuedModules))),
		tx
			.update(t.modules)
			.set({ pausedAt: now, needsReview: true })
			.where(inArray(t.modules.id, jsonIdSet(pausedModules))),
		tx
			.update(t.publicModuleLinks)
			.set({ enabled: false })
			.where(inArray(t.publicModuleLinks.contextId, jsonIdSet(pausedContexts))),
		tx
			.update(t.calendarMappings)
			.set({ active: false })
			.where(and(eq(t.calendarMappings.teacherId, teacherId), inArray(t.calendarMappings.contextId, contexts))),
		// Explicitly remove context-owned private records, including malformed legacy roster links.
		tx.delete(t.gradingDraftReceipts).where(inArray(t.gradingDraftReceipts.contextId, contexts)),
		tx.delete(t.gradeFinalizations).where(inArray(t.gradeFinalizations.contextId, contexts)),
		tx.delete(t.oralSchedules).where(inArray(t.oralSchedules.contextId, contexts)),
		tx.delete(t.oralReceipts).where(inArray(t.oralReceipts.contextId, contexts)),
		tx.delete(t.quizRuns).where(inArray(t.quizRuns.contextId, contexts)),
		tx.delete(t.quizGradeReports).where(inArray(t.quizGradeReports.contextId, contexts)),
		tx.delete(t.quizGradeReceipts).where(inArray(t.quizGradeReceipts.contextId, contexts)),
		tx.delete(t.correctionProposals).where(inArray(t.correctionProposals.contextId, contexts)),
		tx.delete(t.semesterComments).where(inArray(t.semesterComments.contextId, contexts)),
		tx.delete(t.corrections).where(inArray(t.corrections.contextId, contexts)),
		tx
			.delete(t.quizEmailSignupLinks)
			.where(inArray(t.quizEmailSignupLinks.classId, jsonIdSet(source.classRows.map(({ id }) => id)))),
		tx
			.delete(t.quizEmailRequests)
			.where(inArray(t.quizEmailRequests.classId, jsonIdSet(source.classRows.map(({ id }) => id)))),
		tx.delete(t.students).where(inArray(t.students.classId, jsonIdSet(source.classRows.map(({ id }) => id)))),
		tx
			.update(t.classes)
			.set({ revision: sql`${t.classes.revision} + 1` })
			.where(eq(t.classes.academicYear, input.academicYear))
	];
	return { statements, nextContexts };
};

export async function decideAnnualYear(
	db: Pick<Database, 'transaction' | 'select' | 'update' | 'batch'>,
	teacherId: string,
	value: AnnualAction,
	quizCleanup?: AnnualQuizCleanup,
	approval?: ApprovalGuard
): Promise<AnnualReceipt> {
	const parsed = annualActionSchema.safeParse(value);
	if (!parsed.success) error(422, 'Vérifiez la confirmation de l’année et les PDF nécessaires.');
	const input = parsed.data;
	const result = await db.transaction(async (transaction) => {
		const tx = batchTransaction(transaction);
		const fingerprint = await hash(input);
		const [previous] = await tx
			.select()
			.from(t.annualReceipts)
			.where(and(eq(t.annualReceipts.teacherId, teacherId), eq(t.annualReceipts.requestId, input.requestId)));
		if (previous) {
			if (previous.fingerprint !== fingerprint) conflict();
			await approval?.replay(tx);
			return previous;
		}
		await approval?.check(tx, () => reviewAnnualAction(tx, teacherId, input));
		const source = await snapshot(tx, input.academicYear, teacherId);
		if (source.token !== input.reviewToken || source.state?.purgedAt) conflict();
		if (input.action === 'reopen' && !source.state?.archivedAt) conflict();
		if (input.action === 'archive' && source.state?.archivedAt) conflict();
		if (!source.classRows.length && !source.contexts.length) conflict();
		requireClosedAnnualQuizzes(source, input.action);
		const now = new Date();
		const purge =
			input.action === 'purge' ? await annualPurgeStatements(tx, source, teacherId, input, now, quizCleanup) : null;
		const contextIds = jsonIdSet(source.contexts.map(({ id }) => id));
		const moduleIds = jsonIdSet(source.moduleRows.map(({ id }) => id));
		const removed =
			input.action === 'purge'
				? {
						classes: 0,
						students: source.members.length,
						corrections: source.correctionRows.length,
						scores: source.points.length,
						comments: source.comments.length,
						proposals: source.proposals.length,
						decisions: source.decisions.length
					}
				: emptyCounts();
		const receipt: AnnualReceipt = {
			version: 1,
			requestId: input.requestId,
			academicYear: input.academicYear,
			action: input.action,
			completedAt: now.toISOString(),
			removed,
			...(input.action === 'purge' ? { calendar: { connection: false, lessons: 0 } } : {})
		};
		const archivedAt = input.action === 'reopen' ? null : now;
		const purgedAt = input.action === 'purge' ? now : null;
		const pendingQuizRunIds = input.action === 'purge' ? source.quizRuns.map((run) => run.id) : [];
		await runWriteBatches(tx, [
			tx
				.insert(t.academicYears)
				.values({ academicYear: input.academicYear, archivedAt, purgedAt })
				.onConflictDoUpdate({
					target: t.academicYears.academicYear,
					set: {
						archivedAt: input.action === 'reopen' ? null : (source.state?.archivedAt ?? now),
						purgedAt,
						revision: sql`${t.academicYears.revision} + 1`
					}
				}),
			tx
				.update(t.teachingContexts)
				.set({
					archivedAt,
					...(input.action === 'purge' ? { classId: null } : {}),
					revision: sql`${t.teachingContexts.revision} + 1`
				})
				.where(inArray(t.teachingContexts.id, contextIds)),
			// Invalidate older module/MCP drafts even when they omitted the just-archived context.
			tx
				.update(t.modules)
				.set({ revision: sql`${t.modules.revision} + 1` })
				.where(inArray(t.modules.id, moduleIds)),
			...(purge
				? purge.statements
				: [
						tx
							.update(t.classes)
							.set({ revision: sql`${t.classes.revision} + 1` })
							.where(eq(t.classes.academicYear, input.academicYear))
					]),
			tx.insert(t.annualReceipts).values({
				teacherId,
				requestId: input.requestId,
				fingerprint,
				receipt,
				pendingQuizRunIds
			})
		]);
		const quizContexts = new Set(source.quizSources?.map((quiz) => quiz.contextId));
		for (const [sourceId, context] of purge?.nextContexts ?? []) {
			if (!quizContexts.has(sourceId)) continue;
			await copyCourseQuizzes(tx, sourceId, { moduleId: context.moduleId, contextId: context.id });
		}
		await recordTeacherActivity(tx, 'decide_annual_year', {
			teacherId,
			now,
			receiptKey: input.requestId,
			outcome: pendingQuizRunIds.length ? 'cleanup_pending' : 'succeeded'
		});
		return { receipt, requestId: input.requestId, pendingQuizRunIds };
	});
	if (await finishAnnualQuizCleanup(db, teacherId, input.academicYear, result, quizCleanup))
		error(503, quizCleanupPendingMessage);
	return result.receipt;
}
export function getAnnualHistory(
	db: Pick<Database, 'transaction'>,
	academicYear: string,
	contextId: string
): Promise<AnnualHistory> {
	return db.transaction(async (tx) => {
		const [context] = await tx
			.select()
			.from(t.teachingContexts)
			.where(and(eq(t.teachingContexts.id, contextId), eq(t.teachingContexts.academicYear, academicYear)));
		if (!context) error(404, 'Historique indisponible pour cette année.');
		const [module] = await tx.select().from(t.modules).where(eq(t.modules.id, context.moduleId));
		const schedule = await tx
			.select({ id: t.lessons.id, title: t.lessons.title, startsAt: t.lessons.startsAt, endsAt: t.lessons.endsAt })
			.from(t.lessons)
			.where(eq(t.lessons.contextId, contextId))
			.orderBy(asc(t.lessons.startsAt));
		const deadlines = await tx
			.select({ deadline: t.assessmentDeadlines, title: t.assessments.title })
			.from(t.assessmentDeadlines)
			.innerJoin(t.assessments, eq(t.assessmentDeadlines.assessmentId, t.assessments.id))
			.where(eq(t.assessmentDeadlines.contextId, contextId));
		const grid = context.classId ? await getGradeGrid(tx, context.moduleId, contextId, true) : null;
		if (grid) {
			grid.modules = grid.modules.filter((row) => row.id === context.moduleId);
			grid.contexts = grid.contexts.filter((row) => row.id === contextId);
			grid.rubric!.contexts = grid.rubric!.contexts.filter((row) => row.id === contextId);
		}
		return {
			academicYear,
			className: context.className,
			moduleTitle: module.title,
			preparation: preparationReferences(context.preparation.sourceLinks),
			lessons: schedule.map(({ id, title, startsAt, endsAt }) => ({
				id,
				title,
				startsAt: startsAt.toISOString(),
				endsAt: endsAt.toISOString(),
				recap: '',
				toDo: ''
			})),
			deadlines: deadlines.map(({ deadline, title }) => ({
				id: deadline.id,
				title,
				dueAt: deadline.dueAt.toISOString(),
				submissionInstructions: deadline.submissionInstructions
			})),
			grid
		};
	});
}
