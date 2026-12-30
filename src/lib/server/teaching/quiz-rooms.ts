import { error, isHttpError } from '@sveltejs/kit';
import { and, eq, ne } from 'drizzle-orm';
import type { z } from 'zod';
import { idSchema } from '../../domain/contracts.js';
import type { QuizGradeReceipt, QuizGradeWrite } from '../../domain/quiz-content.js';
import { importFingerprint } from '../../domain/module-import.js';
import { quizRoomOpenSchema, quizRosterLimit } from '../../domain/quiz-session.js';
import type {
	QuizRetakeCreate,
	QuizDelegatedRoomGuard,
	QuizLobbyRetirement,
	QuizSessionActor,
	QuizSessionCommand,
	QuizSessionCreate,
	QuizTeacherProjection,
	QuizSessionReceipt
} from '../../domain/quiz-session.js';
import type { Database } from '../db/index.js';
import { publicModuleLinks, quizGradeReports, quizRuns, teachingContexts } from '../db/schema.js';
import { requireActiveYear } from './annual-access.js';
import { getPublicModule } from './publications.js';
import { applyQuizGrade, getQuizDraft, getQuizGradeBaselines } from './quizzes.js';
import { reconcileRoomErasures, wasStudentErased } from './student-erasure.js';
import {
	finishTeacherActivityCleanup,
	finishTeacherActivityCleanupScope,
	recordTeacherActivity
} from '../mcp/activity.js';

export { quizRoomOpenSchema } from '../../domain/quiz-session.js';

type QuizRoomPort = {
	initialize: (input: QuizSessionCreate) => Promise<QuizTeacherProjection>;
	teacherState: () => Promise<QuizTeacherProjection>;
	command: (
		actor: QuizSessionActor,
		command: QuizSessionCommand,
		delegated?: QuizDelegatedRoomGuard,
		uninitializedLobby?: QuizLobbyRetirement
	) => Promise<{
		receipt: QuizSessionReceipt;
		view: unknown;
	}>;
	createRetake: (input: QuizRetakeCreate) => Promise<QuizTeacherProjection>;
	reportGrade: (input: QuizGradeWrite) => Promise<QuizGradeReceipt>;
	eraseParticipant?: (participantId: string) => Promise<unknown>;
};
export type QuizRoomResolver = (id: string) => QuizRoomPort;
type QuizRun = typeof quizRuns.$inferSelect;
type GradeBaseline = Awaited<ReturnType<typeof getQuizGradeBaselines>>[number] & { absenceRunId?: string };
type FollowUpCandidate = { baseline: GradeBaseline; kind: 'ungraded' | 'absence' | 'deferred' };
const conflict: () => never = () => error(409, 'La salle ou les notes ont changé. Actualisez avant de réessayer.');

const requireQuizRosterCapacity = (size: number) => {
	if (size > quizRosterLimit) error(422, `Une salle de quiz peut accueillir jusqu’à ${quizRosterLimit} étudiants.`);
};

const requirePublishedQuizContext = async (db: Pick<Database, 'select'>, contextId: string) => {
	const [link] = await db
		.select({ id: publicModuleLinks.id, publishedContextId: publicModuleLinks.publishedContextId })
		.from(publicModuleLinks)
		.where(eq(publicModuleLinks.contextId, contextId));
	const unavailable: () => never = () => error(422, 'Publiez ce module pour cette classe avant de lancer le quiz.');
	if (link && link.publishedContextId !== contextId) unavailable();
	try {
		await getPublicModule(db, link?.id ?? contextId);
	} catch (cause) {
		if (isHttpError(cause) && cause.status === 404) unavailable();
		throw cause;
	}
};

const followUpCandidates = async (
	db: Pick<Database, 'select'>,
	source: Pick<QuizRun, 'id' | 'quizId'>,
	baselines: GradeBaseline[],
	excludedRunId?: string
) => {
	const reports = await db.select().from(quizGradeReports).where(eq(quizGradeReports.quizId, source.quizId));
	const runs = await db
		.select({ id: quizRuns.id, sourceRunId: quizRuns.sourceRunId, gradeBaselines: quizRuns.gradeBaselines })
		.from(quizRuns)
		.where(and(eq(quizRuns.quizId, source.quizId), excludedRunId ? ne(quizRuns.id, excludedRunId) : undefined));
	const previousStudents = new Set(runs.flatMap((run) => run.gradeBaselines.map((entry) => entry.studentId)));
	const reportsByStudent = new Map(reports.map((report) => [report.studentId, report]));
	const sourceEntries = new Map(
		runs.find((run) => run.id === source.id)?.gradeBaselines.map((entry) => [entry.studentId, entry])
	);
	const laterAttempts = new Set(
		runs
			.filter((run) => run.sourceRunId === source.id)
			.flatMap((run) => run.gradeBaselines.map((entry) => entry.studentId))
	);
	return baselines.flatMap<FollowUpCandidate>((baseline) => {
		if (baseline.correctionStatus?.startsWith('absent_') || laterAttempts.has(baseline.studentId)) return [];
		const report = reportsByStudent.get(baseline.studentId);
		const sourceEntry = sourceEntries.get(baseline.studentId);
		if (!report && baseline.points === null) {
			if (sourceEntry?.deferred && !sourceEntry.absenceRunId) return [{ baseline, kind: 'deferred' }];
			if (!previousStudents.has(baseline.studentId)) return [{ baseline, kind: 'ungraded' }];
		}
		if (
			report &&
			report.runId === (sourceEntry?.deferred ? sourceEntry.absenceRunId : source.id) &&
			report.source === 'absence' &&
			report.points === 0 &&
			report.correctionRevision === baseline.correctionRevision &&
			baseline.points === 0
		)
			return [
				{ baseline: { ...baseline, absenceRunId: report.runId }, kind: sourceEntry?.deferred ? 'deferred' : 'absence' }
			];
		return [];
	});
};

const selectRetakeBaselines = async (
	db: Pick<Database, 'select'>,
	run: Pick<QuizRun, 'quizId' | 'sourceRunId'>,
	participantIds: readonly string[],
	baselines: GradeBaseline[],
	excludedRunId?: string
) => {
	const candidates = await followUpCandidates(
		db,
		{ id: run.sourceRunId!, quizId: run.quizId },
		baselines,
		excludedRunId
	);
	const eligible = new Map(candidates.map(({ baseline }) => [baseline.studentId, baseline]));
	return participantIds.map((id) => eligible.get(id) ?? conflict());
};

export const requireQuizRunWithContext = async (db: Pick<Database, 'select'>, runId: string, teacherId?: string) => {
	if (!idSchema.safeParse(runId).success) error(404, 'Salle indisponible.');
	const [record] = await db
		.select({
			run: quizRuns,
			context: {
				classId: teachingContexts.classId,
				archivedAt: teachingContexts.archivedAt,
				academicYear: teachingContexts.academicYear
			}
		})
		.from(quizRuns)
		.leftJoin(teachingContexts, eq(teachingContexts.id, quizRuns.contextId))
		.where(eq(quizRuns.id, runId));
	if (!record || (teacherId && record.run.teacherId !== teacherId)) error(404, 'Salle indisponible.');
	const { run, context } = record;
	if (!context || context.archivedAt || !context.classId) error(409, 'Cette classe est archivée.');
	await requireActiveYear(db, context.academicYear);
	return { run, classId: context.classId };
};

export const requireQuizRun = async (db: Pick<Database, 'select'>, runId: string, teacherId?: string) =>
	(await requireQuizRunWithContext(db, runId, teacherId)).run;

export const getQuizRoomCandidates = async (db: Database, runId: string, teacherId: string) => {
	const source = await requireQuizRun(db, runId, teacherId);
	if (source.status !== 'closed') conflict();
	const candidates = await followUpCandidates(db, source, await getQuizGradeBaselines(db, source.quizId));
	return candidates.map(({ baseline, kind }) => ({ id: baseline.studentId, name: baseline.name, kind }));
};

export const isUninitializedQuizRoom = (cause: unknown) =>
	cause instanceof Error && cause.message === 'quiz_room_not_initialized';

export const getQuizLobbyRecovery = async (
	db: Pick<Database, 'select'>,
	run: QuizRun
): Promise<QuizLobbyRetirement | undefined> => {
	if (run.status !== 'lobby') return;
	const quiz = await getQuizDraft(db, run.quizId);
	if (quiz.revision !== run.quizRevision || quiz.contextId !== run.contextId) return;
	return {
		id: run.id,
		content: quiz.content,
		createdAt: run.createdAt.getTime(),
		shuffleSeed: run.shuffleSeed,
		sourceSessionId: run.sourceRunId
	};
};

export const getQuizRoomMetadata = async (db: Pick<Database, 'select'>, run: QuizRun) => {
	const quiz = await getQuizDraft(db, run.quizId);
	const [context] = await db.select().from(teachingContexts).where(eq(teachingContexts.id, run.contextId));
	if (!context) conflict();
	const [link] = await db
		.select({ id: publicModuleLinks.id })
		.from(publicModuleLinks)
		.where(eq(publicModuleLinks.contextId, context.id));
	return {
		run: { id: run.id, quizId: run.quizId, contextId: run.contextId, sourceRunId: run.sourceRunId },
		quiz: { id: quiz.id, title: quiz.content.title, moduleId: quiz.moduleId, lessonId: quiz.lessonId },
		context: {
			id: context.id,
			publicContextId: link?.id ?? context.id,
			className: context.className,
			academicYear: context.academicYear
		}
	};
};

export const openQuizRoom = async (
	db: Database,
	roomFor: QuizRoomResolver,
	teacherId: string,
	value: z.input<typeof quizRoomOpenSchema>,
	now = Date.now()
): Promise<QuizTeacherProjection> => {
	const checked = quizRoomOpenSchema.safeParse(value);
	if (!checked.success) error(422, 'Vérifiez les références de la salle.');
	const input = checked.data;
	const fingerprint = await importFingerprint(input);
	const run = await db.transaction(async (tx) => {
		const [existing] = await tx.select().from(quizRuns).where(eq(quizRuns.id, input.id));
		if (existing) {
			if (existing.teacherId !== teacherId || existing.openingFingerprint !== fingerprint) conflict();
			await requireQuizRun(tx, existing.id, teacherId);
			return existing;
		}
		const quiz = await getQuizDraft(tx, input.quizId);
		if (quiz.archived) error(409, 'Restaurez ce quiz avant d’ouvrir une salle.');
		if (quiz.revision !== input.expectedQuizRevision || quiz.needsReview) conflict();
		await requirePublishedQuizContext(tx, quiz.contextId);
		const baselines = await getQuizGradeBaselines(tx, quiz.id);
		const [active] = await tx
			.select({ id: quizRuns.id })
			.from(quizRuns)
			.where(and(eq(quizRuns.quizId, quiz.id), ne(quizRuns.status, 'closed')))
			.limit(1);
		if (active) conflict();
		if (!baselines.length) error(422, 'Ajoutez les étudiants de cette classe avant d’ouvrir la salle.');
		let selected: GradeBaseline[] = baselines;
		if (input.sourceRunId) {
			const source = await requireQuizRun(tx, input.sourceRunId, teacherId);
			if (source.quizId !== quiz.id || source.status !== 'closed') conflict();
			selected = await selectRetakeBaselines(
				tx,
				{ quizId: quiz.id, sourceRunId: source.id },
				input.participantIds!,
				baselines
			);
		} else {
			const [previous] = await tx
				.select({ id: quizRuns.id })
				.from(quizRuns)
				.where(eq(quizRuns.quizId, quiz.id))
				.limit(1);
			if (previous) conflict();
		}
		requireQuizRosterCapacity(selected.length);
		const [created] = await tx
			.insert(quizRuns)
			.values({
				id: input.id,
				quizId: quiz.id,
				contextId: quiz.contextId,
				teacherId,
				quizRevision: quiz.revision,
				openingFingerprint: fingerprint,
				shuffleSeed: crypto.randomUUID(),
				gradeBaselines: selected.map((entry) => ({
					studentId: entry.studentId,
					...(entry.absenceRunId && { absenceRunId: entry.absenceRunId }),
					name: entry.name,
					correctionRevision: entry.correctionRevision,
					requestId: crypto.randomUUID()
				})),
				sourceRunId: input.sourceRunId ?? null,
				createdAt: new Date(now)
			})
			.returning();
		await recordTeacherActivity(tx, 'open_quiz_room', {
			teacherId,
			receiptKey: created.id,
			outcome: 'cleanup_pending'
		});
		return created;
	});
	const view = await initializeQuizRoom(db, roomFor, run);
	await finishTeacherActivityCleanup(db, teacherId, 'open_quiz_room', run.id);
	return view;
};

const initializeQuizRoom = async (db: Database, roomFor: QuizRoomResolver, run: QuizRun) => {
	const quiz = await getQuizDraft(db, run.quizId);
	if (quiz.revision !== run.quizRevision || quiz.contextId !== run.contextId || quiz.archived || quiz.needsReview)
		conflict();
	await reconcileRoomErasures(db, run, roomFor(run.id).eraseParticipant);
	try {
		return await roomFor(run.id).teacherState();
	} catch (cause) {
		if (!isUninitializedQuizRoom(cause) || run.status !== 'lobby') throw cause;
	}
	if (run.sourceRunId) {
		const source = await requireQuizRun(db, run.sourceRunId, run.teacherId);
		await reconcileRoomErasures(db, source, roomFor(source.id).eraseParticipant);
		const previousStudents = new Set(source.gradeBaselines.map((entry) => entry.studentId));
		const newParticipants = run.gradeBaselines
			.filter((entry) => !previousStudents.has(entry.studentId))
			.map((entry) => ({ id: entry.studentId, name: entry.name }));
		return roomFor(run.sourceRunId).createRetake({
			id: run.id,
			...(newParticipants.length ? { newParticipants } : {}),
			participantIds: run.gradeBaselines.map((entry) => entry.studentId),
			protectedParticipantIds: [],
			shuffleSeed: run.shuffleSeed,
			createdAt: run.createdAt.getTime()
		});
	}
	return roomFor(run.id).initialize({
		id: run.id,
		content: quiz.content,
		roster: run.gradeBaselines.map((entry) => ({ id: entry.studentId, name: entry.name })),
		shuffleSeed: run.shuffleSeed,
		createdAt: run.createdAt.getTime()
	});
};

const participantGrade = (
	run: QuizRun,
	participant: QuizTeacherProjection['participants'][number]
): QuizGradeWrite | null => {
	const baseline = run.gradeBaselines.find((entry) => entry.studentId === participant.id);
	if (!baseline || participant.points === null) return null;
	return {
		requestId: baseline.requestId,
		quizId: run.quizId,
		runId: run.id,
		studentId: participant.id,
		expectedCorrectionRevision: baseline.correctionRevision,
		points: participant.points,
		source: participant.status === 'absent' ? 'absence' : participant.status === 'interrupted' ? 'stopped' : 'attempt'
	};
};

const requireFrozenGrade = (run: QuizRun, view: QuizTeacherProjection, input: QuizGradeWrite) => {
	if (view.id !== input.runId || view.status !== 'closed') conflict();
	const participant = view.participants.find((entry) => entry.id === input.studentId);
	if (!participant) conflict();
	const expected = participantGrade(run, participant);
	if (
		!expected ||
		expected.requestId !== input.requestId ||
		expected.quizId !== input.quizId ||
		expected.expectedCorrectionRevision !== input.expectedCorrectionRevision ||
		expected.points !== input.points ||
		expected.source !== input.source
	)
		conflict();
};

export const reportQuizRoomGrade = async (
	db: Database,
	teacherId: string,
	view: QuizTeacherProjection,
	input: QuizGradeWrite
) => {
	const run = await requireQuizRun(db, input.runId, teacherId);
	requireFrozenGrade(run, view, input);
	return applyQuizGrade(db, teacherId, input);
};

export const reportDelegatedQuizRoomGrade = (
	db: Database,
	teacherId: string,
	readView: () => QuizTeacherProjection,
	input: QuizGradeWrite,
	authorize: (tx: Pick<Database, 'select'>) => Promise<void>
) =>
	applyQuizGrade(db, teacherId, input, async (tx) => {
		await authorize(tx);
		const run = await requireQuizRun(tx, input.runId, teacherId);
		requireFrozenGrade(run, readView(), input);
	});

export const synchronizeQuizGrades = async (
	db: Database,
	roomFor: QuizRoomResolver,
	teacherId: string,
	runId: string,
	legacyCloseReceiptKey?: string
) => {
	const run = await requireQuizRun(db, runId, teacherId);
	const view = await roomFor(run.id).teacherState();
	if (view.status !== 'closed') conflict();
	const conflicts: string[] = [];
	const deferred = new Set<string>();
	let reported = 0;
	for (const participant of view.participants) {
		if (participant.status === 'deferred') {
			deferred.add(participant.id);
			continue;
		}
		const input = participantGrade(run, participant);
		if (!input) {
			if (!(await wasStudentErased(db, run.contextId, participant.id))) conflicts.push(participant.id);
			continue;
		}
		try {
			// Each Durable Object RPC has its own external-request budget on Workers Free.
			await roomFor(run.id).reportGrade(input);
			reported++;
		} catch (cause) {
			if (!isHttpError(cause) || (cause.status !== 409 && cause.status !== 404)) throw cause;
			if (await wasStudentErased(db, run.contextId, participant.id)) continue;
			if (cause.status === 404) throw cause;
			conflicts.push(participant.id);
		}
	}
	await db.transaction(async (tx) => {
		// Read inside the transaction so a retried transfer cannot reinsert an erased student.
		const entries = deferred.size ? (await requireQuizRun(tx, run.id, teacherId)).gradeBaselines : undefined;
		await tx
			.update(quizRuns)
			.set({
				status: 'closed',
				gradeBaselines: entries?.map((entry) =>
					deferred.has(entry.studentId) ? { ...entry, deferred: true as const } : entry
				)
			})
			.where(eq(quizRuns.id, run.id));
		await finishTeacherActivityCleanupScope(tx, teacherId, 'command_quiz_room', run.id, legacyCloseReceiptKey);
	});
	return { reported, conflicts };
};

const getChangedReviewedRoster = (
	baselines: Pick<GradeBaseline, 'studentId' | 'name'>[],
	reviewedRoster?: QuizTeacherProjection['participants']
) => {
	if (!reviewedRoster) return undefined;
	const roster = baselines.map(({ studentId: id, name }) => ({ id, name }));
	if (
		roster.length !== reviewedRoster.length ||
		roster.some(({ id, name }, index) => {
			const reviewed = reviewedRoster[index];
			return reviewed.id !== id || reviewed.name !== name;
		})
	)
		return roster;
	return undefined;
};

const freezeStartingCohort = async (
	db: Database,
	teacherId: string,
	runId: string,
	reviewedRoster?: QuizTeacherProjection['participants']
) =>
	db.transaction(async (tx) => {
		const run = await requireQuizRun(tx, runId, teacherId);
		await requirePublishedQuizContext(tx, run.contextId);
		if (run.status === 'closed') conflict();
		if (run.status === 'running') return { run, roster: getChangedReviewedRoster(run.gradeBaselines, reviewedRoster) };
		const quiz = await getQuizDraft(tx, run.quizId);
		if (quiz.revision !== run.quizRevision || quiz.archived || quiz.needsReview) conflict();
		const baselines = await getQuizGradeBaselines(tx, run.quizId);
		const expected: GradeBaseline[] = run.sourceRunId
			? await selectRetakeBaselines(
					tx,
					run,
					run.gradeBaselines.map((entry) => entry.studentId),
					baselines,
					run.id
				)
			: baselines;
		if (!expected.length) error(422, 'Ajoutez les étudiants de cette classe avant de lancer le quiz.');
		requireQuizRosterCapacity(expected.length);
		const roster = getChangedReviewedRoster(expected, reviewedRoster);
		if (roster) return { run, roster };
		const [reserved] = await tx
			.update(quizRuns)
			.set({
				// Reserve the immutable first-start cohort before an RPC response can be lost.
				status: 'running',
				gradeBaselines: expected.map((entry) => ({
					studentId: entry.studentId,
					...(entry.absenceRunId && { absenceRunId: entry.absenceRunId }),
					name: entry.name,
					correctionRevision: entry.correctionRevision,
					requestId:
						run.gradeBaselines.find((baseline) => baseline.studentId === entry.studentId)?.requestId ??
						crypto.randomUUID()
				}))
			})
			.where(and(eq(quizRuns.id, run.id), eq(quizRuns.status, run.status)))
			.returning();
		if (!reserved) conflict();
		return { run: reserved };
	});

const rosterRequestId = async (requestId: string) => {
	const hash = await importFingerprint({ requestId, type: 'first_start_roster' });
	return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
};

export const commandQuizRoom = async (
	db: Database,
	roomFor: QuizRoomResolver,
	teacherId: string,
	runId: string,
	command: QuizSessionCommand,
	delegated?: QuizDelegatedRoomGuard
) => {
	let run = await requireQuizRun(db, runId, teacherId);
	if (
		![
			'start',
			'admit_late',
			'add_time',
			'interrupt',
			'close',
			'abandon_lobby',
			'remove_lobby',
			'remove_expected',
			'replace_device'
		].includes(command.type)
	)
		error(403, 'Cette commande ne relève pas du pilotage enseignant.');
	await reconcileRoomErasures(db, run, roomFor(run.id).eraseParticipant);
	if (command.type === 'start') {
		const room = roomFor(run.id);
		const current = await room.teacherState();
		if (current.status === 'lobby') {
			const review = command.review;
			if (review) {
				const claims = new Set(current.participants.filter(({ status }) => status === 'lobby').map(({ id }) => id));
				if (current.rosterRevision !== review.revision || review.participantIds.some((id) => !claims.has(id)))
					conflict();
			}
			const frozen = await freezeStartingCohort(db, teacherId, run.id, review ? current.participants : undefined);
			run = frozen.run;
			if (frozen.roster || !review) {
				await room.command(
					{ kind: 'teacher' },
					{
						type: 'set_roster',
						requestId: await rosterRequestId(command.requestId),
						roster: frozen.roster ?? run.gradeBaselines.map(({ studentId: id, name }) => ({ id, name })),
						shuffleSeed: run.shuffleSeed,
						expectedRevision: review?.revision
					}
				);
				if (review) error(409, 'La liste de la classe a changé. Vérifiez de nouveau les étudiants avant de démarrer.');
			}
		}
	}
	const room = roomFor(run.id);
	const actor = { kind: 'teacher' } as const;
	const result = await room.command(actor, command, delegated).catch(async (cause: unknown) => {
		if (command.type !== 'abandon_lobby' || delegated || !isUninitializedQuizRoom(cause)) throw cause;
		const lobby = await getQuizLobbyRecovery(db, run);
		if (!lobby) throw cause;
		return room.command(actor, command, undefined, lobby);
	});
	return completeQuizRoomCommand(db, roomFor, run, result.receipt, !delegated || command.type === 'close');
};

export const completeQuizRoomCommand = async (
	db: Database,
	roomFor: QuizRoomResolver,
	run: QuizRun,
	receipt: QuizSessionReceipt,
	syncClosedGrades: boolean
) => {
	const receiptKey = run.id + ':' + receipt.requestId;
	const cleanupScope = receipt.type === 'close' ? run.id : undefined;
	const requestsGradeTransfer = cleanupScope !== undefined && syncClosedGrades;
	await db.transaction(async (tx) => {
		if (receipt.type === 'start')
			await tx
				.update(quizRuns)
				.set({ status: 'running' })
				.where(and(eq(quizRuns.id, run.id), ne(quizRuns.status, 'closed')));
		if (receipt.type === 'abandon_lobby')
			await tx.update(quizRuns).set({ status: 'closed', gradeBaselines: [] }).where(eq(quizRuns.id, run.id));
		const [current] = requestsGradeTransfer
			? await tx
					.select({ status: quizRuns.status })
					.from(quizRuns)
					.where(and(eq(quizRuns.id, run.id), eq(quizRuns.teacherId, run.teacherId)))
			: [];
		if (requestsGradeTransfer && !current) error(404, 'Salle indisponible.');
		await recordTeacherActivity(tx, 'command_quiz_room', {
			teacherId: run.teacherId,
			receiptKey,
			cleanupScope,
			occurredAt: new Date(receipt.receivedAt),
			outcome: current && current.status !== 'closed' ? 'cleanup_pending' : 'succeeded'
		});
	});
	const view = await roomFor(run.id).teacherState();
	if (view.status === 'closed' && receipt.type !== 'abandon_lobby' && syncClosedGrades) {
		const grades = await synchronizeQuizGrades(
			db,
			roomFor,
			run.teacherId,
			run.id,
			cleanupScope ? receiptKey : undefined
		);
		return { receipt, view, grades };
	}
	return { receipt, view };
};
