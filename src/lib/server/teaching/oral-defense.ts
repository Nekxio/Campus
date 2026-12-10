import { recordTeacherActivity } from '../mcp/activity.js';
import type { ApprovalImpact } from '../mcp/approval-impact.js';
import type { ApprovalGuard } from '../mcp/confirmation.js';
import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { importFingerprint } from '../../domain/module-import.js';
import {
	oralGradeCommandSchema,
	oralGradeReceiptSchema,
	oralRefreshSchema,
	oralSaveOutcome,
	oralScheduleCommandSchema,
	oralScheduleReceiptSchema,
	type OralGradeReceipt,
	type OralScheduleReceipt,
	type OralWorkspaceData
} from '../../domain/oral-defense.js';
import type { RubricAssessment } from '../../domain/grading.js';
import type { Database } from '../db/index.js';
import {
	assessments,
	classes,
	corrections,
	oralObservations,
	oralReceipts,
	scores,
	students,
	teachingContexts
} from '../db/schema.js';
import { requireActiveYear } from './annual-access.js';
import { getRubric, writeCorrection } from './grading.js';
import { readOralSchedule, writeOralSchedule } from './oral-schedule.js';

type Store = Pick<Database, 'select' | 'insert' | 'delete' | 'update'>;
type OralApproval = {
	guard: ApprovalGuard;
	project: (tx: Pick<Database, 'transaction'>) => Promise<ApprovalImpact | null>;
};
const oralContext = async (db: Store, contextId: string, assessmentId: string) => {
	const [context] = await db
		.select({
			id: teachingContexts.id,
			moduleId: teachingContexts.moduleId,
			classId: classes.id,
			className: classes.name,
			academicYear: classes.academicYear,
			revision: teachingContexts.revision
		})
		.from(teachingContexts)
		.innerJoin(
			classes,
			and(eq(teachingContexts.classId, classes.id), eq(teachingContexts.academicYear, classes.academicYear))
		)
		.innerJoin(assessments, eq(assessments.moduleId, teachingContexts.moduleId))
		.where(
			and(
				eq(teachingContexts.id, contextId),
				isNull(teachingContexts.archivedAt),
				eq(assessments.id, assessmentId),
				eq(assessments.kind, 'oral'),
				isNull(assessments.retiredAt)
			)
		);
	if (!context) error(404, 'Cette soutenance est indisponible pour cette classe.');
	await requireActiveYear(db, context.academicYear);
	return context;
};

const readParticipants = async (
	db: Store,
	contextId: string,
	assessment: RubricAssessment,
	roster: { id: string; name: string }[],
	ids: string[]
) => {
	const names = new Map(roster.map((member) => [member.id, member.name]));
	if (ids.some((id) => !names.has(id))) error(404, 'Étudiant indisponible dans cette classe.');
	if (!ids.length) return [];
	const scope = and(
		eq(corrections.contextId, contextId),
		eq(corrections.assessmentId, assessment.id),
		inArray(corrections.studentId, ids)
	);
	const [records, points] = await Promise.all([
		db
			.select({
				id: corrections.id,
				studentId: corrections.studentId,
				status: corrections.status,
				revision: corrections.revision,
				needsReview: corrections.needsReview,
				observation: oralObservations.content
			})
			.from(corrections)
			.leftJoin(oralObservations, eq(oralObservations.correctionId, corrections.id))
			.where(scope),
		db
			.select({ studentId: corrections.studentId, lineId: scores.lineId, points: scores.points })
			.from(scores)
			.innerJoin(
				corrections,
				and(eq(corrections.id, scores.correctionId), eq(corrections.assessmentId, scores.assessmentId))
			)
			.where(scope)
	]);
	const byStudent = new Map(records.map((record) => [record.studentId, record]));
	const scoresByStudent = Map.groupBy(points, (score) => score.studentId);
	return ids.map((id) => {
		const record = byStudent.get(id);
		const points = new Map(scoresByStudent.get(id)?.map((score) => [score.lineId, score.points]));
		return {
			id,
			name: names.get(id)!,
			revision: record?.revision ?? 0,
			status: record?.status ?? ('to_evaluate' as const),
			needsReview: record?.needsReview ?? false,
			observation: record?.observation ?? '',
			scores: assessment.lines.map((line) => ({ lineId: line.id, points: points.get(line.id) ?? null }))
		};
	});
};

export const getOralWorkspace = async (
	db: Pick<Database, 'transaction'>,
	contextId: string,
	assessmentId: string,
	selectedIds: string[] = []
): Promise<OralWorkspaceData> => {
	if (!oralRefreshSchema.safeParse({ studentIds: selectedIds }).success) error(400, 'Sélection de passage invalide.');
	return db.transaction(async (tx) => {
		const context = await oralContext(tx, contextId, assessmentId);
		const [rubric, roster, schedule] = await Promise.all([
			getRubric(tx, context.moduleId),
			tx
				.select({ id: students.id, name: students.name })
				.from(students)
				.where(eq(students.classId, context.classId))
				.orderBy(asc(students.position), asc(students.name)),
			readOralSchedule(tx, contextId, assessmentId)
		]);
		const assessment = rubric.assessments.find((a) => a.id === assessmentId)!;
		return {
			contextId,
			...(rubric.contexts.find((item) => item.id === contextId)?.gradeFinalizedAt
				? { finalizedAt: rubric.contexts.find((item) => item.id === contextId)?.gradeFinalizedAt }
				: {}),
			contextRevision: context.revision,
			rubricRevision: rubric.module.revision,
			module: { id: rubric.module.id, title: rubric.module.title },
			classId: context.classId,
			className: context.className,
			academicYear: context.academicYear,
			assessment: { ...assessment, kind: 'oral' as const },
			orals: rubric.assessments.filter((a) => a.kind === 'oral').map(({ id, title }) => ({ id, title })),
			roster,
			schedule,
			participants: await readParticipants(tx, contextId, assessment, roster, selectedIds)
		};
	});
};

const validate = <S extends z.ZodType>(schema: S, value: unknown): z.output<S> => {
	const result = schema.safeParse(value);
	if (!result.success) error(422, 'Vérifiez les champs de la soutenance.');
	return result.data;
};

const oralCommand = async <R extends OralGradeReceipt | OralScheduleReceipt>(
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	contextId: string,
	assessmentId: string,
	kind: 'grade' | 'schedule',
	input: { requestId: string; contextRevision: number },
	receiptSchema: z.ZodType<R>,
	apply: (tx: Store, context: Awaited<ReturnType<typeof oralContext>>) => Promise<R>,
	approval?: OralApproval
): Promise<R> => {
	const fingerprint = await importFingerprint({ kind, contextId, assessmentId, input });
	return db.transaction(async (tx) => {
		const [replay] = await tx
			.select()
			.from(oralReceipts)
			.where(and(eq(oralReceipts.teacherId, teacherId), eq(oralReceipts.requestId, input.requestId)));
		if (replay) {
			if (replay.fingerprint !== fingerprint) error(409, 'Cette demande a déjà servi à un autre enregistrement.');
			await approval?.guard.replay(tx);
			return receiptSchema.parse(replay.receipt);
		}
		const context = await oralContext(tx, contextId, assessmentId);
		if (context.revision !== input.contextRevision)
			error(409, 'Le contexte de cette soutenance a changé. Actualisez-le pour rapprocher vos saisies.');
		if (approval) await approval.guard.check(tx, () => approval.project(tx));
		const receipt = await apply(tx, context);
		await tx.insert(oralReceipts).values({ teacherId, requestId: input.requestId, contextId, fingerprint, receipt });
		await recordTeacherActivity(tx, kind === 'grade' ? 'save_oral_passage' : 'save_oral_schedule', { teacherId });

		return receipt;
	});
};

export const saveOralPassage = async (
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	contextId: string,
	assessmentId: string,
	value: unknown,
	approval?: OralApproval
) => {
	const input = validate(oralGradeCommandSchema, value);
	return oralCommand(
		db,
		teacherId,
		contextId,
		assessmentId,
		'grade',
		input,
		oralGradeReceiptSchema,
		async (tx, context) => {
			const rubric = await getRubric(tx, context.moduleId);
			if (input.rubricRevision !== rubric.module.revision)
				error(409, 'Le barème de cette soutenance a changé. Comparez vos saisies avec les nouveaux critères.');
			const receipt: OralGradeReceipt = { requestId: input.requestId, graded: 0, drafts: 0, absent: 0, updated: 0 };
			for (const student of input.students) {
				const saved = await writeCorrection(tx, contextId, student.studentId, assessmentId, rubric, {
					rubricRevision: input.rubricRevision,
					expectedRevision: student.expectedRevision,
					status: student.status,
					scores: student.scores
				});
				if (
					student.status === 'graded' &&
					saved.previous?.status === 'graded' &&
					saved.previous.needsReview &&
					!student.reviewed
				)
					error(422, 'Confirmez la révision de la fiche avant de valider à nouveau la note.');
				if (student.observation !== undefined)
					await tx
						.insert(oralObservations)
						.values({ correctionId: saved.id, content: student.observation })
						.onConflictDoUpdate({ target: oralObservations.correctionId, set: { content: student.observation } });
				receipt[oralSaveOutcome(student.status, saved.previous)]++;
			}
			return receipt;
		},
		approval
	);
};

export const saveOralSchedule = async (
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	contextId: string,
	assessmentId: string,
	value: unknown,
	approval?: OralApproval
) => {
	const input = validate(oralScheduleCommandSchema, value);
	return oralCommand(
		db,
		teacherId,
		contextId,
		assessmentId,
		'schedule',
		input,
		oralScheduleReceiptSchema,
		(tx, context) => writeOralSchedule(tx, context, assessmentId, input),
		approval
	);
};
