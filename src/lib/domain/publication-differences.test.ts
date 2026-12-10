import { expect, it } from 'vitest';
import { publicationSnapshotSchema } from './publication.js';
import { comparePublicCourses } from './publication-differences.js';

it('identifies a sole reader anchor change with its previous and next public destinations', () => {
	const exercise = '00000000-0000-4000-8000-000000000001';
	const sample = publicationSnapshotSchema.parse({
		version: 2,
		title: 'Cours',
		description: '',
		resources: [],
		deadlines: [],
		lessonNotes: [],
		recap: '',
		toDo: '',
		objectives: [],
		className: 'Promotion',
		academicYear: '2026-2027'
	});
	const first = {
		...sample,
		reader: {
			exerciseLinks: {
				[exercise]: [{ label: 'Voir la méthode', target: { tab: 'supports' as const, anchor: 'objectif' } }]
			}
		}
	};
	const second = {
		...sample,
		reader: {
			exerciseLinks: {
				[exercise]: [{ label: 'Voir la méthode', target: { tab: 'supports' as const, anchor: 'methode' } }]
			}
		}
	};
	expect(comparePublicCourses(first, first)).toEqual([]);
	expect(comparePublicCourses(first, second)).toEqual([
		{ path: expect.stringContaining('Voir la méthode › Destination › Ancre'), before: 'objectif', after: 'methode' }
	]);
});
it('names reordering and removal in a collection of public supports', () => {
	const sample = publicationSnapshotSchema.parse({
		version: 2,
		title: 'Cours',
		description: '',
		resources: [],
		deadlines: [],
		lessonNotes: [],
		recap: '',
		toDo: '',
		objectives: [],
		className: 'Promotion',
		academicYear: '2026-2027'
	});
	const resources = ['A', 'B', 'C'].map((label) => ({
		id: crypto.randomUUID(),
		label,
		url: 'https://example.test/guide',
		kind: 'course' as const
	}));
	const rows = comparePublicCourses({ ...sample, resources }, { ...sample, resources: [resources[1], resources[0]] });
	expect(rows).toContainEqual({ path: 'Liens et supports › Ordre', before: 'A → B', after: 'B → A' });
	expect(rows).toContainEqual({ path: 'Liens et supports › C › Libellé', before: 'C', after: '—' });
});
