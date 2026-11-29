import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { batches } from '../db/batches.js';
import { oralSchedules, oralSessions, oralSlots, oralSlotMembers, students } from '../db/schema.js';
import type { OralScheduleCommand, OralSession, OralSlot } from '../../domain/oral-defense.js';

type Store = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;

export const readOralSchedule = async (db: Store, contextId: string, assessmentId: string) => {
	const [schedule] = await db
		.select()
		.from(oralSchedules)
		.where(and(eq(oralSchedules.contextId, contextId), eq(oralSchedules.assessmentId, assessmentId)));
	if (!schedule) return { revision: 0, sessions: [] };
	const ownSessions = db
		.select({ id: oralSessions.id })
		.from(oralSessions)
		.where(eq(oralSessions.scheduleId, schedule.id));
	const ownSlots = db.select({ id: oralSlots.id }).from(oralSlots).where(inArray(oralSlots.sessionId, ownSessions));
	const [dates, slots, members] = await Promise.all([
		db.select().from(oralSessions).where(eq(oralSessions.scheduleId, schedule.id)).orderBy(asc(oralSessions.position)),
		db.select().from(oralSlots).where(inArray(oralSlots.sessionId, ownSessions)).orderBy(asc(oralSlots.position)),
		db
			.select()
			.from(oralSlotMembers)
			.where(inArray(oralSlotMembers.slotId, ownSlots))
			.orderBy(asc(oralSlotMembers.position))
	]);
	const membersBySlot = Map.groupBy(members, (member) => member.slotId);
	const slotsBySession = Map.groupBy(slots, (slot) => slot.sessionId);
	const sessions: OralSession[] = dates.map((date) => ({
		id: date.id,
		startsAt: date.startsAt.toISOString(),
		slots: (slotsBySession.get(date.id) ?? []).flatMap((slot): OralSlot[] => {
			const studentIds = (membersBySlot.get(slot.id) ?? []).map((member) => member.studentId);
			// Removing the last student from the roster also retires their planned passage.
			if (slot.kind === 'passage' && !studentIds.length) return [];
			return [
				{ id: slot.id, kind: slot.kind, durationMinutes: slot.durationMinutes, postponed: slot.postponed, studentIds }
			];
		})
	}));
	return { revision: schedule.revision, sessions };
};

export const writeOralSchedule = async (
	tx: Store,
	context: { id: string; moduleId: string; classId: string },
	assessmentId: string,
	input: OralScheduleCommand
) => {
	const members = [...new Set(input.sessions.flatMap((session) => session.slots.flatMap((slot) => slot.studentIds)))];
	for (const ids of batches(members)) {
		const enrolled = await tx
			.select({ id: students.id })
			.from(students)
			.where(and(eq(students.classId, context.classId), inArray(students.id, ids)));
		if (enrolled.length !== ids.length) error(404, 'Étudiant indisponible dans cette classe.');
	}
	const scope = and(eq(oralSchedules.contextId, context.id), eq(oralSchedules.assessmentId, assessmentId));
	const claim =
		input.expectedRevision === 0
			? tx
					.insert(oralSchedules)
					.values({ contextId: context.id, moduleId: context.moduleId, assessmentId })
					.onConflictDoNothing({ target: [oralSchedules.contextId, oralSchedules.assessmentId] })
			: tx
					.update(oralSchedules)
					.set({ revision: input.expectedRevision + 1 })
					.where(and(scope, eq(oralSchedules.revision, input.expectedRevision)));
	const [schedule] = await claim.returning();
	if (!schedule) error(409, 'Le planning a changé. Rechargez sa version actuelle pour comparer vos modifications.');
	if (input.expectedRevision > 0) await tx.delete(oralSessions).where(eq(oralSessions.scheduleId, schedule.id));
	const dates = input.sessions.map((session, position) => ({
		id: session.id,
		startsAt: new Date(session.startsAt),
		scheduleId: schedule.id,
		position
	}));
	for (const rows of batches(dates)) {
		const inserted = await tx
			.insert(oralSessions)
			.values(rows)
			.onConflictDoNothing({ target: oralSessions.id })
			.returning({ id: oralSessions.id });
		if (inserted.length !== rows.length) error(422, 'Une date appartient déjà à un autre planning.');
	}
	const slots = input.sessions.flatMap((session) =>
		session.slots.map(({ id, kind, durationMinutes, postponed }, position) => ({
			id,
			kind,
			durationMinutes,
			postponed,
			sessionId: session.id,
			position
		}))
	);
	for (const rows of batches(slots)) {
		const inserted = await tx
			.insert(oralSlots)
			.values(rows)
			.onConflictDoNothing({ target: oralSlots.id })
			.returning({ id: oralSlots.id });
		if (inserted.length !== rows.length) error(422, 'Un créneau appartient déjà à un autre planning.');
	}
	const slotMembers = input.sessions.flatMap((session) =>
		session.slots.flatMap((slot) =>
			slot.studentIds.map((studentId, position) => ({ slotId: slot.id, studentId, position }))
		)
	);
	for (const rows of batches(slotMembers)) await tx.insert(oralSlotMembers).values(rows);
	return { requestId: input.requestId, revision: schedule.revision };
};
