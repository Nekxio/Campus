import type { OralWorkspaceData } from '../domain/oral-defense.js';

export const oralSequence = (
	data: Pick<OralWorkspaceData, 'schedule' | 'roster'>,
	ids: string[],
	slotId: string | null
) => {
	const scheduled = data.schedule.sessions
		.flatMap((session) => session.slots)
		.filter((slot) => slot.kind === 'passage');
	const members = new Set(ids);
	const matches = scheduled.filter(
		(slot) => slot.studentIds.length === members.size && slot.studentIds.every((id) => members.has(id))
	);
	const slot = slotId ? matches.find((slot) => slot.id === slotId) : matches.length === 1 ? matches[0] : null;
	if (slot) {
		const available = scheduled.filter((item) => !item.postponed || item.id === slot.id);
		const index = available.findIndex((item) => item.id === slot.id);
		const next = available[index + 1];
		return {
			slot,
			position: index + 1,
			total: available.length,
			next: next ? { studentIds: next.studentIds, durationMinutes: next.durationMinutes, slotId: next.id } : null
		};
	}
	const last = data.roster.reduce((last, member, index) => (members.has(member.id) ? index : last), -1);
	const next = data.roster[last + 1];
	return { slot: null, position: null, total: null, next: last >= 0 && next ? { studentIds: [next.id] } : null };
};
