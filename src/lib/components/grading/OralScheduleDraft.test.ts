import { describe, expect, it } from 'vitest';
import {
	oralScheduleDraft,
	oralScheduleSessions,
	slotStartTimes,
	moveScheduleSlot,
	sameSchedule,
	reconcileScheduleDraft
} from './OralScheduleDraft.js';

const slot = (id: string, durationMinutes: number, postponed = false) => ({
	id,
	durationMinutes,
	kind: 'passage' as const,
	studentIds: [id],
	postponed
});

describe('oral scheduling in Paris', () => {
	it('retains an unchanged stored minute even when it is ambiguous or has stored seconds', () => {
		const saved = [{ id: 'morning', startsAt: '2026-10-25T01:30:27.000Z', slots: [] }];
		const draft = oralScheduleDraft(saved);
		expect(draft.sessions[0].startsAt).toBe('2026-10-25T02:30');
		expect(oralScheduleSessions(draft.sessions, saved)).toEqual(saved);
		draft.sessions[0].startsAt = '2026-10-25T02:45';
		expect(() => oralScheduleSessions(draft.sessions, saved)).toThrow();
		draft.sessions[0].startsAt = '2026-03-29T02:30';
		expect(() => oralScheduleSessions(draft.sessions, saved)).toThrow();
		draft.sessions[0].startsAt = '2026-10-25T10:15';
		expect(oralScheduleSessions(draft.sessions, saved)[0].startsAt).toBe('2026-10-25T09:15:00.000Z');
	});

	it('accounts for the pause, skips postponed passages and recomputes times after a move', () => {
		const session = {
			id: 'morning',
			startsAt: '2026-11-30T08:00:00.000Z',
			slots: [
				slot('alix', 15),
				{ ...slot('pause', 5), kind: 'break' as const, studentIds: [] },
				slot('lou', 20, true),
				slot('noe', 10)
			]
		};
		const sessions = oralScheduleDraft([session]).sessions;
		expect(slotStartTimes(session.startsAt, sessions[0].slots)).toEqual([
			'2026-11-30T08:00:00.000Z',
			'2026-11-30T08:15:00.000Z',
			null,
			'2026-11-30T08:20:00.000Z'
		]);
		moveScheduleSlot(sessions, 'noe', 'morning', 0);
		expect(sessions[0].slots.map((s) => s.id)).toEqual(['noe', 'alix', 'pause', 'lou']);
		expect(slotStartTimes(session.startsAt, sessions[0].slots).at(2)).toBe('2026-11-30T08:25:00.000Z');
		expect(session.slots[0].id).toBe('alix');
	});

	it('reprograms a postponed group at another date and keeps its members and duration', () => {
		const sessions = oralScheduleDraft([
			{
				id: 'monday',
				startsAt: '2026-11-30T08:00:00.000Z',
				slots: [{ ...slot('group', 15, true), studentIds: ['alix', 'noe'] }]
			},
			{ id: 'tuesday', startsAt: '2026-12-01T08:00:00.000Z', slots: [] }
		]).sessions;
		moveScheduleSlot(sessions, 'group', 'tuesday');
		expect(sessions[0].slots).toEqual([]);
		expect(sessions[1].slots).toEqual([
			{ id: 'group', kind: 'passage', durationMinutes: 15, studentIds: ['alix', 'noe'], postponed: false }
		]);
	});

	it('keeps earlier times visible while an invalid duration prevents estimating later passages', () => {
		const start = '2026-11-30T08:00:00.000Z';
		for (const invalid of [NaN, 0, 2.5, 1441, 1e16]) {
			expect(slotStartTimes(start, [slot('first', 15), slot('editing', invalid), slot('next', 10)])).toEqual([
				start,
				'2026-11-30T08:15:00.000Z',
				null
			]);
		}
	});

	it('retains an edited date and incorporates independent dates after reviewing a conflict', () => {
		const previous = [{ id: 'first', startsAt: '2026-12-01T08:00:00.000Z', slots: [slot('alix', 15)] }];
		const own = oralScheduleDraft(previous).sessions;
		own[0].slots[0].durationMinutes = 12;
		const current = [
			...previous,
			{ id: 'added-in-other-tab', startsAt: '2026-12-02T08:00:00.000Z', slots: [slot('lou', 10)] }
		];
		const merged = reconcileScheduleDraft(previous, current, own);
		expect(merged.map((s) => s.id)).toEqual(['first', 'added-in-other-tab']);
		expect(merged[0].slots[0].durationMinutes).toBe(12);
		expect(merged[1]).toEqual(oralScheduleDraft(current).sessions[1]);
	});

	it('leaves the draft clean when saved fields arrive in a different order', () => {
		const first = { id: 'first', startsAt: '2026-12-01T08:00', slots: [slot('alix', 15)] };
		const reordered = {
			...first,
			slots: [{ kind: 'passage' as const, id: 'alix', postponed: false, studentIds: ['alix'], durationMinutes: 15 }]
		};
		expect(sameSchedule([first], [reordered])).toBe(true);
		reordered.slots[0].durationMinutes = 10;
		expect(sameSchedule([first], [reordered])).toBe(false);
	});

	it('keeps a concurrently moved passage only once and respects a locally removed passage', () => {
		const first = { id: 'first', startsAt: '2026-12-01T08:00:00.000Z', slots: [slot('alix', 15), slot('lou', 10)] };
		const second = { id: 'second', startsAt: '2026-12-02T08:00:00.000Z', slots: [] };
		const draft = oralScheduleDraft([first, second]).sessions;
		moveScheduleSlot(draft, 'alix', 'second');
		draft[0].slots = [];
		const current = [
			{ ...first, slots: [] },
			second,
			{ id: 'third', startsAt: '2026-12-03T08:00:00.000Z', slots: [slot('lou', 10), slot('alix', 15), slot('noe', 8)] }
		];
		const merged = reconcileScheduleDraft([first, second], current, draft);
		expect(merged.map((session) => session.slots.map(({ id }) => id))).toEqual([[], ['alix'], ['noe']]);
	});
});
