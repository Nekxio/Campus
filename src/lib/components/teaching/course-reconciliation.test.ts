import { describe, expect, it } from 'vitest';
import { reconcileCourseEdits } from './course-reconciliation.js';

describe('reconciling teaching edits', () => {
	it('combines edits to different fields and different resources, retaining the current revision', () => {
		const base = {
			title: 'Cours',
			expectedRevision: 1,
			resources: [
				{ id: 'a', label: 'A' },
				{ id: 'b', label: 'B' }
			]
		};
		const local = { ...base, resources: [{ id: 'a', label: 'Support' }, base.resources[1]] };
		const current = {
			...base,
			title: 'Atelier',
			expectedRevision: 2,
			resources: [base.resources[0], { id: 'b', label: 'Fiche' }]
		};
		expect(reconcileCourseEdits(base, local, current)).toEqual({
			value: {
				title: 'Atelier',
				expectedRevision: 2,
				resources: [
					{ id: 'a', label: 'Support' },
					{ id: 'b', label: 'Fiche' }
				]
			},
			conflicts: []
		});
	});
	it('requires the teacher to resolve a concurrent edit or deletion of the same object', () => {
		const base = { resources: [{ id: 'a', label: 'A' }], title: 'Base' };
		const mine = { resources: [], title: 'My title' };
		const saved = { resources: [{ id: 'a', label: 'Their resource' }], title: 'Their title' };
		const review = reconcileCourseEdits(base, mine, saved);
		expect(review.conflicts).toHaveLength(2);
		const choices = Object.fromEntries(review.conflicts.map(({ key }) => [key, 'saved' as const]));
		expect(reconcileCourseEdits(base, mine, saved, choices)).toEqual({ value: saved, conflicts: [] });
	});
	it('recognizes the confirmed contents after a response is lost', () => {
		expect(reconcileCourseEdits({ title: 'A' }, { title: 'B' }, { title: 'B' })).toEqual({
			value: { title: 'B' },
			conflicts: []
		});
	});
});
