import { oralSlotSchema, type OralSession, type OralSlot } from '#lib/domain/oral-defense.js';
import { fromDateInput, toDateInput } from '#lib/teaching/calendar.js';

export type OralScheduleDraft = { sessions: OralSession[] };

export const oralScheduleDraft = (sessions: OralSession[]): OralScheduleDraft => ({
	sessions: sessions.map((session) => ({
		id: session.id,
		startsAt: toDateInput(session.startsAt),
		slots: session.slots.map((slot) => ({ ...slot, studentIds: [...slot.studentIds] }))
	}))
});

export const scheduleStartInstant = (session: OralSession, saved: OralSession[]) => {
	const original = saved.find(({ id }) => id === session.id);
	if (original && toDateInput(original.startsAt) === session.startsAt) return original.startsAt;
	try {
		return fromDateInput(session.startsAt);
	} catch {
		return null;
	}
};

export const scheduleDateError = 'Choisissez une date et une heure de Paris valides et non ambiguës.';

export const oralScheduleSessions = (sessions: OralSession[], saved: OralSession[]): OralSession[] =>
	sessions.map((session) => {
		const startsAt = scheduleStartInstant(session, saved);
		if (!startsAt) throw new Error(scheduleDateError);
		return { ...session, startsAt };
	});

export const slotStartTimes = (startsAt: string | null, slots: OralSlot[]): (string | null)[] => {
	let next = startsAt === null ? NaN : new Date(startsAt).getTime();
	return slots.map((slot) => {
		if (slot.postponed || !Number.isFinite(next)) return null;
		const start = new Date(next).toISOString();
		next += oralSlotSchema.shape.durationMinutes.safeParse(slot.durationMinutes).success
			? slot.durationMinutes * 60_000
			: NaN;
		return start;
	});
};

export const moveScheduleSlot = (sessions: OralSession[], slotId: string, destinationId: string, index?: number) => {
	const source = sessions.find((session) => session.slots.some(({ id }) => id === slotId));
	const destination = sessions.find(({ id }) => id === destinationId);
	if (!source || !destination) return;
	const sourceIndex = source.slots.findIndex(({ id }) => id === slotId);
	const [slot] = source.slots.splice(sourceIndex, 1);
	if (source.id !== destination.id) slot.postponed = false;
	destination.slots.splice(index ?? destination.slots.length, 0, slot);
};

const sessionContent = (session: OralSession) =>
	JSON.stringify([
		session.id,
		session.startsAt,
		session.slots.map((slot) => [slot.id, slot.kind, slot.studentIds, slot.durationMinutes, slot.postponed])
	]);

export const sameSchedule = (left: OralSession[], right: OralSession[]) =>
	left.length === right.length &&
	left.every((session, index) => sessionContent(session) === sessionContent(right[index]));

export const reconcileScheduleDraft = (previous: OralSession[], current: OralSession[], draft: OralSession[]) => {
	const previousDraft = new Map(oralScheduleDraft(previous).sessions.map((session) => [session.id, session]));
	const own = new Map(draft.map((session) => [session.id, session]));
	const sessionIds = new Set([...previousDraft.keys(), ...own.keys()]);
	const editedIds = new Set(
		[...sessionIds].filter((id) => {
			const before = previousDraft.get(id);
			const after = own.get(id);
			return !before || !after || sessionContent(before) !== sessionContent(after);
		})
	);
	// A passage moved in both versions must occur only once after reconciliation.
	const editedSlots = new Set(
		[...previous, ...draft]
			.filter((session) => editedIds.has(session.id))
			.flatMap((session) => session.slots.map((slot) => slot.id))
	);
	const currentDraft = oralScheduleDraft(current).sessions.map((session) => ({
		...session,
		slots: session.slots.filter((slot) => !editedSlots.has(slot.id))
	}));
	const byId = new Map(currentDraft.map((session) => [session.id, session]));
	return [
		...draft.flatMap((session) => (editedIds.has(session.id) ? session : byId.get(session.id)) ?? []),
		...currentDraft.filter(({ id }) => !previousDraft.has(id) && !own.has(id))
	];
};
