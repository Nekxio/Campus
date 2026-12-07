import { error } from '@sveltejs/kit';
import { and, asc, count, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { importFingerprint } from '../../domain/module-import.js';
import type { QuizLobbyRetirement } from '../../domain/quiz-session.js';
import type { Database } from '../db/index.js';
import {
	oralReceipts,
	oralSchedules,
	oralSessions,
	oralSlotMembers,
	oralSlots,
	quizRuns,
	quizDrafts,
	studentErasures,
	teachingContexts
} from '../db/schema.js';

type Store = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;
export type QuizParticipantCleanup = (
	runId: string,
	participantId: string,
	retirement?: QuizLobbyRetirement
) => Promise<boolean | void>;

const emptyQuizLobby = (id: string) =>
	and(eq(quizRuns.id, id), eq(quizRuns.status, 'lobby'), sql`json_array_length(${quizRuns.gradeBaselines}) = 0`);

export const getEmptyQuizLobbyRetirement = async (
	db: Pick<Database, 'select'>,
	id: string
): Promise<QuizLobbyRetirement | undefined> => {
	const [lobby] = await db
		.select({
			id: quizRuns.id,
			content: quizDrafts.content,
			shuffleSeed: quizRuns.shuffleSeed,
			createdAt: quizRuns.createdAt,
			sourceSessionId: quizRuns.sourceRunId
		})
		.from(quizRuns)
		.innerJoin(quizDrafts, and(eq(quizDrafts.id, quizRuns.quizId), eq(quizDrafts.revision, quizRuns.quizRevision)))
		.where(emptyQuizLobby(id));
	return lobby && { ...lobby, createdAt: lobby.createdAt.getTime() };
};

// The durable room never started, even if a concurrent SQL start reservation succeeded.
export const recordEmptyQuizLobbyRetirement = (tx: Pick<Database, 'update'>, id: string) =>
	tx.update(quizRuns).set({ status: 'closed', gradeBaselines: [] }).where(eq(quizRuns.id, id));

export const studentErasureTarget = (studentId: string) => importFingerprint({ erasedStudentId: studentId });

export const findStudentErasure = async (db: Pick<Database, 'select'>, target: string) => {
	const [erasure] = await db.select().from(studentErasures).where(eq(studentErasures.target, target));
	return erasure;
};

export const wasStudentErased = async (db: Pick<Database, 'select'>, contextId: string, studentId: string) => {
	const [erasure] = await db
		.select({ target: studentErasures.target })
		.from(studentErasures)
		.innerJoin(teachingContexts, eq(teachingContexts.classId, studentErasures.classId))
		.where(and(eq(teachingContexts.id, contextId), eq(studentErasures.target, await studentErasureTarget(studentId))));
	return Boolean(erasure);
};

const pendingClassErasures = (classId: string) =>
	and(eq(studentErasures.classId, classId), isNotNull(studentErasures.pendingParticipantId));

export const countPendingStudentErasures = async (db: Pick<Database, 'select'>, classId: string) => {
	const [row] = await db.select({ total: count() }).from(studentErasures).where(pendingClassErasures(classId));
	return row.total;
};

export const getPendingRoomErasureIds = async (db: Pick<Database, 'select'>, contextId: string, runId: string) => {
	const pending = await db
		.select({ id: studentErasures.pendingParticipantId })
		.from(studentErasures)
		.innerJoin(teachingContexts, eq(teachingContexts.classId, studentErasures.classId))
		.where(
			and(
				eq(teachingContexts.id, contextId),
				isNotNull(studentErasures.pendingParticipantId),
				sql`exists (select 1 from json_each(${studentErasures.pendingRoomIds}) where value = ${runId})`
			)
		);
	return pending.flatMap(({ id }) => (id ? [id] : []));
};

export const reconcileRoomErasures = async (
	db: Pick<Database, 'select'>,
	run: { id: string; contextId: string },
	erase?: (participantId: string) => Promise<unknown>
) => {
	const ids = await getPendingRoomErasureIds(db, run.contextId, run.id);
	if (!ids.length) return;
	if (!erase || ids.length > 8)
		error(409, 'Poursuivez l’effacement des étudiants depuis la classe avant d’ouvrir cette salle.');
	for (const id of ids) await erase(id);
};

const clearOralRecords = async (tx: Store, classId: string, studentId: string) => {
	const affectedPassages = tx
		.select({ slotId: oralSlotMembers.slotId })
		.from(oralSlotMembers)
		.where(eq(oralSlotMembers.studentId, studentId));
	const contextualSchedules = tx
		.select({ id: oralSchedules.id })
		.from(oralSchedules)
		.innerJoin(teachingContexts, eq(teachingContexts.id, oralSchedules.contextId))
		.where(eq(teachingContexts.classId, classId));
	const touchedSessions = tx
		.select({ id: oralSessions.id })
		.from(oralSessions)
		.where(inArray(oralSessions.scheduleId, contextualSchedules));
	await tx
		.update(oralSchedules)
		.set({ revision: sql`${oralSchedules.revision} + 1` })
		.where(
			inArray(
				oralSchedules.id,
				tx
					.select({ id: oralSessions.scheduleId })
					.from(oralSessions)
					.innerJoin(oralSlots, eq(oralSlots.sessionId, oralSessions.id))
					.where(and(inArray(oralSessions.id, touchedSessions), inArray(oralSlots.id, affectedPassages)))
			)
		);
	await tx
		.delete(oralSlots)
		.where(
			and(
				inArray(oralSlots.sessionId, touchedSessions),
				inArray(oralSlots.id, affectedPassages),
				sql`(select count(*) from ${oralSlotMembers} where ${oralSlotMembers.slotId} = ${oralSlots.id}) = 1`
			)
		);
	await tx.delete(oralReceipts).where(
		and(
			inArray(
				oralReceipts.contextId,
				tx.select({ id: teachingContexts.id }).from(teachingContexts).where(eq(teachingContexts.classId, classId))
			),
			sql`exists (select 1 from json_tree(${oralReceipts.receipt})
					where key = ${studentId} or (type = 'text' and atom = ${studentId}))`
		)
	);
};

export const stageStudentErasure = async (
	tx: Store,
	classId: string,
	studentId: string,
	target: string,
	commandFingerprint: string
) => {
	const roomContexts = tx
		.select({ id: teachingContexts.id })
		.from(teachingContexts)
		.where(eq(teachingContexts.classId, classId));
	const roomScope = inArray(quizRuns.contextId, roomContexts);
	// An older room can hold a removed participant even after they dropped out of the SQL baseline.
	const rooms = await tx
		.select({ id: quizRuns.id })
		.from(quizRuns)
		.where(roomScope)
		.orderBy(asc(sql`case ${quizRuns.status} when 'running' then 0 when 'lobby' then 1 else 2 end`), asc(quizRuns.id));
	const pendingRoomIds = rooms.map(({ id }) => id);
	const [erasure] = await tx
		.insert(studentErasures)
		.values({
			target,
			classId,
			commandFingerprint,
			pendingParticipantId: pendingRoomIds.length ? studentId : null,
			pendingRoomIds
		})
		.returning();
	await tx
		.update(quizRuns)
		.set({
			gradeBaselines: sql`(select json_group_array(json(value)) from json_each(${quizRuns.gradeBaselines})
			where json_extract(value, '$.studentId') <> ${studentId})`
		})
		.where(
			and(
				roomScope,
				sql`exists (select 1 from json_each(${quizRuns.gradeBaselines}) where json_extract(value, '$.studentId') = ${studentId})`
			)
		);
	await clearOralRecords(tx, classId, studentId);
	return erasure;
};

export const findPendingClassStudentErasure = async (db: Pick<Database, 'select'>, classId: string) => {
	const [erasure] = await db
		.select()
		.from(studentErasures)
		.where(pendingClassErasures(classId))
		.orderBy(asc(studentErasures.target))
		.limit(1);
	return erasure;
};

export const requireNewStudentIds = async (db: Pick<Database, 'select'>, ids: string[]) => {
	const targets = await Promise.all(ids.map(studentErasureTarget));
	const [existing] = await db
		.select({ target: studentErasures.target })
		.from(studentErasures)
		.where(inArray(studentErasures.target, targets))
		.limit(1);
	if (existing) error(409, 'Attribuez un nouvel identifiant à cet étudiant.');
};
