import { describe, it, expect } from 'vitest';
import { oralSequence } from './oral-sequence.js';
import type { OralSlot } from '../domain/oral-defense.js';
const slot = (id: string, studentIds: string[], postponed = false): OralSlot => ({
	id,
	studentIds,
	kind: studentIds.length ? 'passage' : 'break',
	durationMinutes: 10,
	postponed
});
const slots = [
	slot('first', ['a', 'b']),
	slot('pause', []),
	slot('later', ['c'], true),
	slot('next', ['d']),
	slot('again', ['b', 'a'])
];
const roster = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id }));
const data = { schedule: { revision: 1, sessions: [{ id: 's', startsAt: '2026-01-02T10:00:00Z', slots }] }, roster };
describe('oral passage sequence', () => {
	it('continues a scheduled group after pauses and postponed slots, without confusing a repeated group', () => {
		expect(oralSequence(data, ['b', 'a'], 'first')).toMatchObject({
			slot: { id: 'first' },
			next: { studentIds: ['d'], slotId: 'next' },
			position: 1,
			total: 3
		});
		expect(oralSequence(data, ['a', 'b'], 'again').next).toBeNull();
		expect(oralSequence(data, ['a', 'b'], null).slot).toBeNull();
		expect(oralSequence(data, ['d'], 'first').slot).toBeNull();
	});
	it('continues an unscheduled passage in roster order without duplicating its participants', () => {
		expect(oralSequence({ ...data, schedule: { revision: 0, sessions: [] } }, ['a', 'b'], null).next).toEqual({
			studentIds: ['c']
		});
	});
});
