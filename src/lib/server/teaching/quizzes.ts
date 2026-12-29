import { recordTeacherActivity } from '../mcp/activity.js';
import { reviewQuizArchive } from '../mcp/draft-impact.js';
import { error } from '@sveltejs/kit';
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Database } from '../db/index.js';
import {
	assessments,
	corrections,
	lessons,
	quizDraftReceipts,
	quizDrafts,
	quizGradeReceipts,
	quizGradeReports,
	quizRuns,
	rubricLines,
	scores,
	students,
	teachingContexts
} from '../db/schema.js';
import {
	mergeQuizContentPatch,
	quizArchiveSchema,
	quizArchiveReceiptSchema,
	quizDraftPatchSchema,
	quizDraftReceiptSchema,
	quizDraftSchema,
	quizDraftWriteSchema,
	quizLineBindingSchema,
	type QuizLineBinding,
	quizGradeReceiptSchema,
	quizGradeWriteSchema,
	type QuizArchive,
	type QuizArchiveReceipt,
	type QuizDraft,
	type QuizDraftPatch,
	type QuizDraftReceipt,
	type QuizDraftWrite,
	type QuizGradeReceipt,
	type QuizGradeWrite
} from '../../domain/quiz-content.js';
import { idSchema } from '../../domain/contracts.js';
import { importFingerprint } from '../../domain/module-import.js';
import { requireActiveYear } from './annual-access.js';
import { requireOpenGrades } from './grade-finalization-read.js';
import { getRubricForWrite, replaceRubric } from './grading.js';
import { requireRosterEntry } from './roster.js';
import type { ApprovalImpact } from '../mcp/approval-impact.js';
import type { ApprovalGuard } from '../mcp/confirmation.js';

type Store = Pick<Database, 'select' | 'insert' | 'update'>;
type DraftOptions = {
	markForReview?: boolean;
	expectedModuleId?: string;
	approval?: { guard: ApprovalGuard; project: (tx: Store) => Promise<ApprovalImpact | null> };
};
const conflict: () => never = () => error(409, 'Les références du quiz ont changé. Actualisez avant de réessayer.');
const unavailable: () => never = () => error(404, 'Ce quiz est indisponible.');
const validated = <S extends z.ZodType>(schema: S, value: unknown): z.output<S> => {
	const parsed = schema.safeParse(value);
	if (!parsed.success) error(422, 'Vérifiez les questions, les réponses et les références du quiz.');
	return parsed.data;
};

export const getQuizDraft = async (db: Pick<Database, 'select'>, id: string): Promise<QuizDraft> => {
	if (!idSchema.safeParse(id).success) unavailable();
	const [record] = await db.select().from(quizDrafts).where(eq(quizDrafts.id, id));
	if (!record) unavailable();
	return quizDraftSchema.parse({
		id: record.id,
		moduleId: record.moduleId,
		contextId: record.contextId,
		lessonId: record.lessonId,
		assessmentId: record.assessmentId,
		lineId: record.lineId,
		revision: record.revision,
		needsReview: record.needsReview,
		archived: record.archived,
		content: record.content
	});
};

export const listQuizDrafts = async (
	db: Pick<Database, 'select'>,
	moduleId: string,
	contextId?: string
): Promise<QuizDraft[]> => {
	validated(idSchema, moduleId);
	if (contextId) validated(idSchema, contextId);
	const records = await db
		.select({ id: quizDrafts.id })
		.from(quizDrafts)
		.where(and(eq(quizDrafts.moduleId, moduleId), ...(contextId ? [eq(quizDrafts.contextId, contextId)] : [])))
		.orderBy(asc(quizDrafts.createdAt), asc(quizDrafts.id));
	return Promise.all(records.map((record) => getQuizDraft(db, record.id)));
};

const requireQuizContext = async (db: Store, contextId: string, moduleId: string) => {
	const [context] = await db.select().from(teachingContexts).where(eq(teachingContexts.id, contextId));
	if (!context || context.moduleId !== moduleId) error(422, 'Choisissez le contexte exact de ce module.');
	if (context.archivedAt || !context.classId) conflict();
	await requireActiveYear(db, context.academicYear);
	return context;
};

const requireQuizLine = async (
	db: Store,
	quiz: { moduleId: string; assessmentId: string; lineId: string },
	maxPoints: number,
	status = 422
) => {
	const [row] = await db
		.select({ line: rubricLines, assessment: assessments })
		.from(rubricLines)
		.innerJoin(assessments, eq(assessments.id, rubricLines.assessmentId))
		.where(
			and(
				eq(rubricLines.id, quiz.lineId),
				eq(assessments.id, quiz.assessmentId),
				eq(assessments.moduleId, quiz.moduleId)
			)
		);
	if (
		!row ||
		row.line.retiredAt ||
		row.assessment.retiredAt ||
		row.assessment.kind !== 'quiz' ||
		row.assessment.purpose !== 'graded' ||
		row.line.maxPoints !== maxPoints
	)
		error(status, 'La ligne du quiz doit appartenir à sa section notée et avoir un point par question.');
	return row;
};

const gradedQuiz = (quiz: QuizDraft) => {
	if (!quiz.assessmentId || !quiz.lineId)
		error(422, 'Associez une ligne de barème au quiz avant d’ouvrir une salle notée.');
	return { ...quiz, assessmentId: quiz.assessmentId, lineId: quiz.lineId };
};

const writeDraft = async (
	db: Store,
	teacherId: string,
	input: QuizDraftWrite,
	fingerprint: string,
	options: DraftOptions
): Promise<QuizDraftReceipt> => {
	const [previous] = await db.select().from(quizDrafts).where(eq(quizDrafts.id, input.id));
	if ((previous?.revision ?? 0) !== input.expectedRevision) conflict();
	if (previous?.archived) error(409, 'Restaurez ce quiz avant de le modifier.');
	await requireQuizContext(db, input.contextId, input.moduleId);
	if (input.lessonId) {
		const [lesson] = await db.select().from(lessons).where(eq(lessons.id, input.lessonId));
		if (!lesson || lesson.contextId !== input.contextId) error(422, 'Choisissez une séance de ce contexte.');
	}
	if (Boolean(input.assessmentId) !== Boolean(input.lineId))
		error(422, 'Choisissez une section et sa ligne de barème.');
	if (input.assessmentId && input.lineId) {
		await requireQuizLine(
			db,
			{ moduleId: input.moduleId, assessmentId: input.assessmentId, lineId: input.lineId },
			input.content.questions.length
		);
		const [other] = await db
			.select({ id: quizDrafts.id })
			.from(quizDrafts)
			.where(and(eq(quizDrafts.contextId, input.contextId), eq(quizDrafts.lineId, input.lineId)));
		if (other && other.id !== input.id) conflict();
	}
	if (previous) {
		const [run] = await db.select({ id: quizRuns.id }).from(quizRuns).where(eq(quizRuns.quizId, input.id)).limit(1);
		if (run) conflict();
	}
	const approval = options.approval;
	if (approval) await approval.guard.check(db, () => approval.project(db));
	const values = {
		moduleId: input.moduleId,
		contextId: input.contextId,
		lessonId: input.lessonId,
		assessmentId: input.assessmentId,
		lineId: input.lineId,
		content: input.content,
		needsReview: options.markForReview ?? false,
		revision: input.expectedRevision + 1
	};
	if (previous) {
		const changed = await db
			.update(quizDrafts)
			.set(values)
			.where(and(eq(quizDrafts.id, input.id), eq(quizDrafts.revision, input.expectedRevision)))
			.returning({ id: quizDrafts.id });
		if (!changed.length) conflict();
	} else {
		await db.insert(quizDrafts).values({ id: input.id, ...values });
	}
	const receipt = quizDraftReceiptSchema.parse({
		requestId: input.requestId,
		quizId: input.id,
		revision: values.revision
	});
	await db
		.insert(quizDraftReceipts)
		.values({ teacherId, requestId: input.requestId, quizId: input.id, fingerprint, receipt });
	return receipt;
};

const replayDraft = async <T>(
	db: Store,
	teacherId: string,
	requestId: string,
	fingerprint: string,
	schema: z.ZodType<T>
) => {
	const [saved] = await db
		.select()
		.from(quizDraftReceipts)
		.where(and(eq(quizDraftReceipts.teacherId, teacherId), eq(quizDraftReceipts.requestId, requestId)));
	if (!saved) return null;
	if (saved.fingerprint !== fingerprint) conflict();
	return schema.parse(saved.receipt);
};

export const saveQuizDraft = async (
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	value: QuizDraftWrite,
	options: DraftOptions = {}
): Promise<QuizDraftReceipt> => {
	const input = validated(quizDraftWriteSchema, value);
	const fingerprint = await importFingerprint({
		action: 'save-quiz',
		input,
		markForReview: options.markForReview ?? false
	});
	return db.transaction(async (tx) => {
		const replay = await replayDraft(tx, teacherId, input.requestId, fingerprint, quizDraftReceiptSchema);
		if (!replay) {
			const receipt = await writeDraft(tx, teacherId, input, fingerprint, options);
			await recordTeacherActivity(tx, options.markForReview ? 'create_quiz_draft' : 'save_quiz_draft', { teacherId });
			return receipt;
		}
		await options.approval?.guard.replay(tx);
		return replay;
	});
};

export const bindQuizLine = async (db: Database, teacherId: string, value: QuizLineBinding) => {
	const input = validated(quizLineBindingSchema, value);
	const fingerprint = await importFingerprint({ action: 'bind-quiz-line', input });
	return db.transaction(async (tx) => {
		const replay = await replayDraft(tx, teacherId, input.requestId, fingerprint, quizDraftReceiptSchema);
		if (replay) return replay;
		const quiz = await getQuizDraft(tx, input.quizId);
		if (quiz.moduleId !== input.moduleId) unavailable();
		if (quiz.revision !== input.expectedRevision || quiz.lineId || quiz.archived) conflict();
		await requireOpenGrades(tx, quiz.contextId);
		const rubric = await getRubricForWrite(tx, quiz.moduleId);
		if (rubric.module.revision !== input.expectedRubricRevision) conflict();
		const section = rubric.assessments.find((entry) => entry.id === input.assessmentId);
		if (
			(input.assessmentId && (!section || section.kind !== 'quiz' || section.purpose !== 'graded')) ||
			(input.lineId && !section)
		)
			error(422, 'Choisissez une section de quiz notés.');
		const assessmentId = section?.id ?? crypto.randomUUID();
		const lineId = input.lineId ?? crypto.randomUUID();
		if (!input.lineId) {
			const group = section?.groups[0] ?? { id: crypto.randomUUID(), title: 'Quiz' };
			const line = {
				id: lineId,
				groupId: group.id,
				label: quiz.content.title,
				description: '',
				maxPoints: quiz.content.questions.length
			};
			const sections = section
				? rubric.assessments.map((entry) =>
						entry.id === assessmentId
							? { ...entry, groups: entry.groups.length ? entry.groups : [group], lines: [...entry.lines, line] }
							: entry
					)
				: [
						...rubric.assessments,
						{
							id: assessmentId,
							title: 'Quiz',
							kind: 'quiz' as const,
							purpose: 'graded' as const,
							groups: [group],
							lines: [line]
						}
					];
			await replaceRubric(tx, quiz.moduleId, {
				assessments: sections,
				results: rubric.results,
				contexts: [],
				expectedRevision: rubric.module.revision
			});
		}
		const receipt = await writeDraft(
			tx,
			teacherId,
			{
				id: quiz.id,
				moduleId: quiz.moduleId,
				contextId: quiz.contextId,
				content: quiz.content,
				lessonId: quiz.lessonId,
				assessmentId,
				lineId,
				expectedRevision: input.expectedRevision,
				requestId: input.requestId
			},
			fingerprint,
			{ markForReview: quiz.needsReview }
		);
		await recordTeacherActivity(tx, 'save_quiz_draft', { teacherId });
		return receipt;
	});
};

export const patchQuizDraft = async (
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	value: QuizDraftPatch,
	options: DraftOptions = {}
): Promise<QuizDraftReceipt> => {
	const input = validated(quizDraftPatchSchema, value);
	const fingerprint = await importFingerprint({
		action: 'patch-quiz',
		input,
		markForReview: options.markForReview ?? false
	});
	return db.transaction(async (tx) => {
		const replay = await replayDraft(tx, teacherId, input.requestId, fingerprint, quizDraftReceiptSchema);
		if (replay) {
			const approved = await options.approval?.guard.replay(tx);
			if (
				!approved &&
				options.expectedModuleId &&
				(await getQuizDraft(tx, input.id)).moduleId !== options.expectedModuleId
			)
				unavailable();
			return replay;
		}
		const current = await getQuizDraft(tx, input.id);
		if (options.expectedModuleId && current.moduleId !== options.expectedModuleId) unavailable();
		let content;
		try {
			content = mergeQuizContentPatch(current.content, input.patch, input.removeQuestionIds, input.removeOptionIds);
		} catch {
			error(422, 'La modification doit conserver un quiz valide et nommer précisément les suppressions.');
		}
		const receipt = await writeDraft(
			tx,
			teacherId,
			{
				id: current.id,
				moduleId: current.moduleId,
				contextId: current.contextId,
				lessonId: current.lessonId,
				assessmentId: current.assessmentId,
				lineId: current.lineId,
				requestId: input.requestId,
				expectedRevision: input.expectedRevision,
				content
			},
			fingerprint,
			options
		);
		await recordTeacherActivity(tx, 'patch_quiz_draft', { teacherId });
		return receipt;
	});
};

export const setQuizArchive = async (
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	value: QuizArchive,
	approval?: ApprovalGuard
): Promise<QuizArchiveReceipt> => {
	const input = validated(quizArchiveSchema, value);
	const fingerprint = await importFingerprint({ action: 'set-quiz-archive', input });
	return db.transaction(async (tx) => {
		const replay = await replayDraft(tx, teacherId, input.requestId, fingerprint, quizArchiveReceiptSchema);
		if (replay) {
			await approval?.replay(tx);
			return replay;
		}
		await approval?.check(tx, () => reviewQuizArchive(tx, input));
		const [quiz] = await tx
			.select({ revision: quizDrafts.revision, archived: quizDrafts.archived })
			.from(quizDrafts)
			.where(
				and(
					eq(quizDrafts.id, input.id),
					eq(quizDrafts.moduleId, input.moduleId),
					eq(quizDrafts.contextId, input.contextId)
				)
			);
		if (!quiz) return unavailable();
		const context = await requireQuizContext(tx, input.contextId, input.moduleId);
		if (
			quiz.revision !== input.expectedRevision ||
			context.revision !== input.expectedContextRevision ||
			quiz.archived === input.archived
		)
			conflict();
		const [open] = await tx
			.select({ id: quizRuns.id })
			.from(quizRuns)
			.where(and(eq(quizRuns.quizId, input.id), ne(quizRuns.status, 'closed')))
			.limit(1);
		if (open) error(409, 'Fermez la salle en cours avant d’archiver ce quiz.');
		// Visibility affects the reviewed publication. Frozen sittings retain the content revision.
		const [updated] = await tx
			.update(teachingContexts)
			.set({ revision: sql`${teachingContexts.revision} + 1` })
			.where(
				and(eq(teachingContexts.id, input.contextId), eq(teachingContexts.revision, input.expectedContextRevision))
			)
			.returning({ revision: teachingContexts.revision });
		if (!updated) return conflict();
		await tx.update(quizDrafts).set({ archived: input.archived }).where(eq(quizDrafts.id, input.id));
		const receipt = {
			requestId: input.requestId,
			quizId: input.id,
			contextRevision: updated.revision,
			archived: input.archived
		};
		await tx
			.insert(quizDraftReceipts)
			.values({ teacherId, requestId: input.requestId, quizId: input.id, fingerprint, receipt });
		await recordTeacherActivity(tx, 'set_quiz_archive', { teacherId });
		return receipt;
	});
};

export const getQuizGradeBaselines = async (db: Store, quizId: string) => {
	const draft = await getQuizDraft(db, quizId);
	if (draft.archived) return [];
	const quiz = gradedQuiz(draft);
	await requireQuizLine(db, quiz, quiz.content.questions.length, 422);
	const context = await requireQuizContext(db, quiz.contextId, quiz.moduleId);
	const records = await db
		.select({
			studentId: students.id,
			name: students.name,
			correctionRevision: corrections.revision,
			correctionStatus: corrections.status,
			points: scores.points
		})
		.from(students)
		.leftJoin(
			corrections,
			and(
				eq(corrections.studentId, students.id),
				eq(corrections.contextId, quiz.contextId),
				eq(corrections.assessmentId, quiz.assessmentId)
			)
		)
		.leftJoin(scores, and(eq(scores.correctionId, corrections.id), eq(scores.lineId, quiz.lineId)))
		.where(eq(students.classId, context.classId!))
		.orderBy(asc(students.position));
	return records.map((record) => ({
		...record,
		correctionRevision: record.correctionRevision ?? 0
	}));
};

const requireUnrelatedQuizTransfers = async (
	db: Store,
	correction: typeof corrections.$inferSelect,
	input: QuizGradeWrite,
	lineId: string
) => {
	if (input.expectedCorrectionRevision > correction.revision) conflict();
	const records = await db
		.select({
			receipt: quizGradeReceipts.receipt,
			requestId: quizGradeReceipts.requestId,
			quizId: quizGradeReports.quizId
		})
		.from(quizGradeReceipts)
		.innerJoin(
			quizGradeReports,
			eq(quizGradeReports.id, sql<string>`json_extract(${quizGradeReceipts.receipt}, '$.reportId')`)
		)
		.where(
			and(
				eq(quizGradeReceipts.contextId, correction.contextId),
				eq(quizGradeReceipts.studentId, correction.studentId),
				eq(quizGradeReports.correctionId, correction.id),
				ne(quizGradeReports.lineId, lineId)
			)
		);
	const revisions = new Set<number>();
	for (const record of records) {
		const parsed = quizGradeReceiptSchema.safeParse(record.receipt);
		if (!parsed.success) continue;
		const receipt = parsed.data;
		if (
			receipt.requestId === record.requestId &&
			receipt.quizId === record.quizId &&
			receipt.studentId === correction.studentId &&
			receipt.correctionRevision > input.expectedCorrectionRevision &&
			receipt.correctionRevision <= correction.revision
		)
			revisions.add(receipt.correctionRevision);
	}
	// Every manual save leaves a gap, including edits that restore the previous values.
	if (revisions.size !== correction.revision - input.expectedCorrectionRevision) conflict();
};

const reportQuizGrade = async (
	db: Store,
	teacherId: string,
	input: QuizGradeWrite,
	fingerprint: string
): Promise<QuizGradeReceipt> => {
	const quiz = gradedQuiz(await getQuizDraft(db, input.quizId));
	await requireOpenGrades(db, quiz.contextId);
	await requireQuizContext(db, quiz.contextId, quiz.moduleId);
	await requireRosterEntry(db, quiz.contextId, input.studentId);
	await requireQuizLine(db, quiz, quiz.content.questions.length, 409);
	if (input.points > quiz.content.questions.length) error(422, 'Les points dépassent le nombre de questions.');
	const [run] = await db.select().from(quizRuns).where(eq(quizRuns.id, input.runId));
	if (!run || run.quizId !== quiz.id || run.contextId !== quiz.contextId || run.teacherId !== teacherId)
		error(422, 'Cette passation ne correspond pas au quiz sélectionné.');
	const [correction] = await db
		.select()
		.from(corrections)
		.where(
			and(
				eq(corrections.contextId, quiz.contextId),
				eq(corrections.studentId, input.studentId),
				eq(corrections.assessmentId, quiz.assessmentId)
			)
		);
	if (correction?.status.startsWith('absent_')) conflict();
	const currentRevision = correction?.revision ?? 0;
	if (currentRevision !== input.expectedCorrectionRevision) {
		if (!correction) conflict();
		await requireUnrelatedQuizTransfers(db, correction, input, quiz.lineId);
	}
	const [target] = correction
		? await db
				.select()
				.from(scores)
				.where(and(eq(scores.correctionId, correction.id), eq(scores.lineId, quiz.lineId)))
		: [];
	const [previous] = await db
		.select()
		.from(quizGradeReports)
		.where(
			and(
				eq(quizGradeReports.contextId, quiz.contextId),
				eq(quizGradeReports.studentId, input.studentId),
				eq(quizGradeReports.lineId, quiz.lineId)
			)
		);
	if (previous) {
		if (
			previous.source !== 'absence' ||
			previous.points !== 0 ||
			target?.points !== 0 ||
			previous.correctionRevision !== correction?.revision ||
			(run.gradeBaselines.find((entry) => entry.studentId === input.studentId)?.absenceRunId ?? run.sourceRunId) !==
				previous.runId
		)
			conflict();
	} else if (target?.points != null) conflict();
	const correctionId = correction?.id ?? crypto.randomUUID();
	const correctionRevision = currentRevision + 1;
	if (correction) {
		const changed = await db
			.update(corrections)
			.set({ revision: correctionRevision })
			.where(and(eq(corrections.id, correctionId), eq(corrections.revision, currentRevision)))
			.returning({ id: corrections.id });
		if (!changed.length) conflict();
	} else {
		await db.insert(corrections).values({
			id: correctionId,
			moduleId: quiz.moduleId,
			contextId: quiz.contextId,
			studentId: input.studentId,
			assessmentId: quiz.assessmentId,
			revision: correctionRevision
		});
	}
	await db
		.insert(scores)
		.values({
			correctionId,
			assessmentId: quiz.assessmentId,
			lineId: quiz.lineId,
			points: input.points
		})
		.onConflictDoUpdate({
			target: [scores.correctionId, scores.lineId],
			set: { points: input.points }
		});
	await db
		.update(quizGradeReports)
		.set({ correctionRevision })
		.where(
			and(eq(quizGradeReports.correctionId, correctionId), eq(quizGradeReports.correctionRevision, currentRevision))
		);
	const activeLines = await db
		.select({ maxPoints: rubricLines.maxPoints, points: scores.points })
		.from(rubricLines)
		.leftJoin(scores, and(eq(scores.lineId, rubricLines.id), eq(scores.correctionId, correctionId)))
		.where(and(eq(rubricLines.assessmentId, quiz.assessmentId), isNull(rubricLines.retiredAt)));
	if (
		!correction?.needsReview &&
		activeLines.every(
			(line) =>
				line.points !== null && Number.isInteger(line.points) && line.points >= 0 && line.points <= line.maxPoints
		)
	)
		await db.update(corrections).set({ status: 'graded' }).where(eq(corrections.id, correctionId));
	const reportId = previous?.id ?? crypto.randomUUID();
	const reportValues = {
		runId: run.id,
		correctionId,
		points: input.points,
		source: input.source,
		correctionRevision
	};
	if (previous) await db.update(quizGradeReports).set(reportValues).where(eq(quizGradeReports.id, reportId));
	else
		await db.insert(quizGradeReports).values({
			id: reportId,
			quizId: quiz.id,
			contextId: quiz.contextId,
			studentId: input.studentId,
			lineId: quiz.lineId,
			...reportValues
		});
	const receipt = quizGradeReceiptSchema.parse({
		requestId: input.requestId,
		quizId: quiz.id,
		runId: run.id,
		studentId: input.studentId,
		reportId,
		correctionRevision
	});
	await db.insert(quizGradeReceipts).values({
		teacherId,
		requestId: input.requestId,
		studentId: input.studentId,
		contextId: quiz.contextId,
		fingerprint,
		receipt
	});
	return receipt;
};

export const applyQuizGrade = async (
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	value: QuizGradeWrite,
	authorize?: (tx: Pick<Database, 'select'>) => Promise<void>
): Promise<QuizGradeReceipt> => {
	const input = validated(quizGradeWriteSchema, value);
	const fingerprint = await importFingerprint(input);
	return db.transaction(async (tx) => {
		await authorize?.(tx);
		const [previous] = await tx
			.select()
			.from(quizGradeReceipts)
			.where(and(eq(quizGradeReceipts.teacherId, teacherId), eq(quizGradeReceipts.requestId, input.requestId)));
		if (previous) {
			if (previous.fingerprint !== fingerprint) conflict();
			return quizGradeReceiptSchema.parse(previous.receipt);
		}
		return reportQuizGrade(tx, teacherId, input, fingerprint);
	});
};
