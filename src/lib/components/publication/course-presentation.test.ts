import { describe, expect, it } from 'vitest';
import type { PublicationSnapshot } from '#lib/domain/publication.js';
import {
	buildCourseSupports,
	courseSupportFilters,
	pageCourseSupports,
	selectRailDeadline
} from './course-presentation.js';

type Deadline = PublicationSnapshot['deadlines'][number];
const renderedAt = Date.parse('2026-10-27T12:00:00Z');
const earlier: Deadline = {
	label: 'Première remise',
	dueAt: '2026-10-25T12:00:00Z',
	submissionInstructions: 'Déposer le premier livrable.'
};
const past: Deadline = {
	label: 'Dernière remise passée',
	dueAt: '2026-10-26T12:00:00Z',
	submissionInstructions: ''
};
const equal: Deadline = {
	label: 'Remise à l’heure de référence',
	dueAt: '2026-10-27T12:00:00Z',
	submissionInstructions: 'Utiliser le lien des consignes.'
};
const future: Deadline = {
	label: 'Prochaine remise',
	dueAt: '2026-10-28T12:00:00Z',
	submissionInstructions: 'Déposer le projet.'
};
const later: Deadline = {
	label: 'Dernière remise à venir',
	dueAt: '2026-10-29T12:00:00Z',
	submissionInstructions: 'Déposer le second livrable.'
};

describe('published course supports', () => {
	const exercise = (id: string, semester?: 'S1' | 'S2', title = id) => ({
		id,
		title,
		semester,
		instructions: '',
		solution: '',
		code: ''
	});
	const lesson = (id: string, startsAt: string, exerciseIds: string[], label = id, semester?: 'S1' | 'S2') => ({
		id,
		label,
		startsAt,
		exerciseIds,
		semester,
		recap: '',
		toDo: ''
	});
	const documents = [
		{ id: 'slides', label: 'Diaporama du module', kind: 'course' as const, url: 'https://example.org/slides' }
	];
	const exercises = [
		exercise('practice', 'S2'),
		exercise('afternoon', 'S1'),
		exercise('plan', 'S1'),
		exercise('trial', 'S1'),
		exercise('legacy')
	];
	const lessons = [
		lesson('later', '2027-03-04T14:00:00Z', ['practice']),
		lesson('pm', '2026-12-03T13:00:00Z', ['afternoon']),
		lesson('am', '2026-12-03T09:00:00Z', ['trial', 'plan'])
	];

	it('orders workshops by lesson time and follows the explicit order within a lesson', () => {
		const supports = buildCourseSupports(documents, exercises, lessons);
		expect(supports.map((item) => item.id)).toEqual(['slides', 'trial', 'plan', 'afternoon', 'practice', 'legacy']);
		expect(supports[1]).toMatchObject({ kind: 'workshop', semester: 'S1', lesson: lessons[2] });
		expect(courseSupportFilters(supports)).toEqual({
			hasTypes: true,
			semesters: ['S1', 'S2'],
			lessons: [...lessons].reverse()
		});
	});

	it('prefers the workshop semester, falls back to the lesson semester and keeps undated workshops at the end', () => {
		const supports = buildCourseSupports(
			[],
			[
				exercise('loose', 'S1'),
				exercise('later', 'S1'),
				exercise('legacy'),
				exercise('inherited'),
				exercise('override', 'S2')
			],
			[
				lesson('pm', '2026-12-03T13:00:00Z', ['later'], 'Later lesson', 'S2'),
				lesson('am', '2026-12-03T09:00:00Z', ['override', 'inherited'], 'Earlier lesson', 'S1')
			]
		);
		const idsFor = (scope: 'all' | 'S1' | 'S2') =>
			pageCourseSupports(supports, { query: '', scope, page: 1 }).items.map(({ id }) => id);
		expect(idsFor('all')).toEqual(['override', 'inherited', 'later', 'loose', 'legacy']);
		expect(idsFor('S1')).toEqual(['inherited', 'later', 'loose']);
		expect(idsFor('S2')).toEqual(['override']);
	});

	it('shows semester choices only when they narrow the published workshops or cases', () => {
		const s1 = [exercise('first', 'S1'), exercise('second', 'S1')];
		const caseDraft = {
			id: 'case',
			title: 'Case',
			status: 'draft' as const,
			semester: 'S2' as const,
			sections: [{ id: 'brief', markdown: '## Brief' }]
		};
		expect(courseSupportFilters(buildCourseSupports(documents, s1, lessons, [caseDraft])).semesters).toEqual([]);
		expect(
			courseSupportFilters(buildCourseSupports(documents, s1, lessons, [{ ...caseDraft, status: 'published' }]))
				.semesters
		).toEqual(['S1', 'S2']);
		expect(courseSupportFilters(buildCourseSupports(documents, [...s1, exercise('legacy')], [])).semesters).toEqual([
			'S1'
		]);
	});

	it('paginates 14 legacy workshops in author order without inferring semesters or lessons from their titles', () => {
		const legacy = Array.from({ length: 14 }, (_, index) =>
			exercise(
				`A${String(index + 1).padStart(2, '0')}`,
				undefined,
				`S1 · Séance 1 · A${String(index + 1).padStart(2, '0')}`
			)
		);
		const supports = buildCourseSupports(documents, legacy, []);
		expect(courseSupportFilters(supports)).toEqual({ hasTypes: true, semesters: [], lessons: [] });
		expect(pageCourseSupports(supports, { query: '', scope: 'all', page: 2 })).toMatchObject({
			page: 2,
			pageCount: 3,
			first: 7,
			last: 12,
			total: 14,
			items: supports.slice(7, 13),
			documents: [{ id: 'slides' }]
		});
		expect(
			pageCourseSupports(supports, { query: 'a06', scope: 'workshops', page: 1 }).items.map((item) => item.id)
		).toEqual(['A06']);
		expect(pageCourseSupports(supports, { query: '', scope: 'S1', page: 1 }).total).toBe(0);
	});

	it('paginates only workshops and combines accent-insensitive search with scope', () => {
		const workshops = Array.from({ length: 59 }, (_, index) =>
			exercise(`A${index + 1}`, index < 29 ? 'S1' : 'S2', index === 29 ? 'Équipe projet' : `Atelier ${index + 1}`)
		);
		const firstLesson = lesson('team', '2026-12-03T09:00:00Z', ['A1', 'A2'], 'Travail en équipe');
		const supports = buildCourseSupports(documents, workshops, [firstLesson]);
		const lastPage = pageCourseSupports(supports, { query: '', scope: 'all', page: 11 });
		expect(lastPage).toMatchObject({ page: 10, pageCount: 10, first: 55, last: 59, total: 59 });
		expect(lastPage.items.map((item) => item.id)).toEqual(['A55', 'A56', 'A57', 'A58', 'A59']);
		expect(
			pageCourseSupports(supports, { query: '  EQUIPE  ', scope: 'all', page: 1 }).items.map((item) => item.id)
		).toEqual(['A1', 'A2', 'A30']);
		expect(
			pageCourseSupports(supports, { query: '2 equipe atelier', scope: 'S1', page: 1 }).items.map((item) => item.id)
		).toEqual(['A2']);
		expect(
			pageCourseSupports(supports, { query: 'equipe', scope: 'S2', page: 1 }).items.map((item) => item.id)
		).toEqual(['A30']);
		expect(
			pageCourseSupports(supports, { query: 'atelier 2', scope: 'lesson:team', page: 1 }).items.map((item) => item.id)
		).toEqual(['A2']);
		expect(
			pageCourseSupports(supports, { query: '', scope: 'documents', page: 1 }).documents.map((item) => item.id)
		).toEqual(['slides']);
		expect(pageCourseSupports(supports, { query: 'equipe', scope: 'documents', page: 1 })).toMatchObject({
			items: [],
			page: 1,
			first: 0,
			last: 0,
			total: 0
		});
	});

	it('finds published references by title and semester independently of the workshop page', () => {
		const reference = (id: string, title: string, status: 'draft' | 'published') => ({
			id,
			title,
			status,
			semester: 'S2' as const,
			sections: [{ id: 'brief', markdown: '## Brief\n\nRead the case.' }]
		});
		const pixel = reference('pixel', 'Pixel & Manette · Brief et données', 'published');
		const festival = reference('festival', 'Cas du festival · Dossier S2', 'published');
		const draft = reference('draft', 'Pixel · Brouillon', 'draft');
		const workshops = Array.from({ length: 7 }, (_, index) => exercise(`atelier-${index}`, 'S2', `Pixel ${index}`));
		const supports = buildCourseSupports(documents, workshops, [], [pixel, festival, draft]);
		const all = pageCourseSupports(supports, { query: '', scope: 'all', page: 1 });
		const filtered = pageCourseSupports(supports, { query: '  PIXEL  ', scope: 'S2', page: 2 });
		expect(all.references.map(({ id }) => id)).toEqual(['pixel', 'festival']);
		expect(all.documents.map(({ id }) => id)).toEqual(['slides']);
		expect(filtered).toMatchObject({ page: 2, total: 7, first: 7, last: 7, items: [{ id: 'atelier-6' }] });
		expect(filtered.references.map(({ id }) => id)).toEqual(['pixel']);
		expect(filtered.documents).toEqual([]);
		expect(pageCourseSupports(supports, { query: 'donnees', scope: 'documents', page: 2 })).toMatchObject({
			page: 1,
			total: 0,
			items: [],
			references: [{ id: 'pixel' }]
		});
		expect(pageCourseSupports(supports, { query: '', scope: 'S1', page: 1 }).references).toEqual([]);
		expect(courseSupportFilters(buildCourseSupports([], [], [], [pixel])).semesters).toEqual([]);
	});
});

describe('selectRailDeadline', () => {
	it('returns null for an empty list', () => {
		expect(selectRailDeadline([], renderedAt)).toBeNull();
	});

	it('selects the earliest future deadline from unsorted input', () => {
		expect(selectRailDeadline([later, past, earlier, future], renderedAt)).toBe(future);
	});

	it('includes a deadline exactly at the supplied clock', () => {
		expect(selectRailDeadline([future, past, equal], renderedAt)).toBe(equal);
	});

	it('falls back to the latest past deadline when none is upcoming', () => {
		expect(selectRailDeadline([past, earlier], renderedAt)).toBe(past);
	});

	it('compares instants rather than local timestamp strings across the Paris clock change', () => {
		const beforeChange = { ...past, dueAt: '2026-10-25T02:45:00+02:00' };
		const afterChange = { ...future, dueAt: '2026-10-25T02:15:00+01:00' };
		const clock = Date.parse('2026-10-25T01:00:00Z');
		expect(selectRailDeadline([afterChange, beforeChange], clock)).toBe(afterChange);
		expect(selectRailDeadline([afterChange, beforeChange], clock + 60 * 60 * 1000)).toBe(afterChange);
	});

	it('keeps the first upcoming entry on equal instants, including different UTC offsets', () => {
		const first = { ...equal, dueAt: '2026-10-27T13:00:00+01:00', submissionInstructions: 'A' };
		const second = { ...equal, submissionInstructions: 'B' };
		expect(selectRailDeadline([later, first, second, past], renderedAt)).toBe(first);
		expect(selectRailDeadline([second, first, later, past], renderedAt)).toBe(second);
	});

	it('keeps the last past entry on equal instants without merging its instructions', () => {
		const first = { ...past, submissionInstructions: 'Premières modalités.' };
		const second = { ...past, submissionInstructions: 'Autres modalités.' };
		expect(selectRailDeadline([first, earlier, second], renderedAt)).toBe(second);
		expect(selectRailDeadline([second, earlier, first], renderedAt)).toBe(first);
	});

	it('sorts a copy and preserves every entry, field, timestamp and object identity', () => {
		const first = Object.freeze({
			...equal,
			submissionInstructions: 'Modalités longues.\n'.repeat(200)
		});
		const second = Object.freeze({ ...equal, submissionInstructions: '', futureField: 'retained' });
		const deadlines = Object.freeze([Object.freeze({ ...later }), first, second, Object.freeze({ ...past })]);
		const before = JSON.stringify(deadlines);
		expect(selectRailDeadline(deadlines, renderedAt)).toBe(first);
		expect(selectRailDeadline(deadlines, renderedAt + 1)).toBe(deadlines[0]);
		expect(selectRailDeadline([second], renderedAt)?.futureField).toBe('retained');
		expect(selectRailDeadline([first], renderedAt)).toBe(first);
		expect(JSON.stringify(deadlines)).toBe(before);
		expect(deadlines).toHaveLength(4);
		expect(deadlines[1]).toBe(first);
		expect(deadlines[2]).toBe(second);
	});

	it('matches the previous renderer selection for fixed clocks and input orders', () => {
		const entries = [earlier, past, equal, future, later, { ...equal, submissionInstructions: 'Distinct' }];
		const orders = [entries, [...entries].reverse(), [future, equal, earlier, later, entries[5], past]];
		const clocks = [Date.parse('2026-10-24T00:00:00Z'), renderedAt, renderedAt + 1, Date.parse('2026-10-30T00:00:00Z')];
		for (const deadlines of orders) {
			for (const clock of clocks) {
				const ordered = [...deadlines].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
				const upcoming = ordered.find((deadline) => Date.parse(deadline.dueAt) >= clock) ?? null;
				expect(selectRailDeadline(deadlines, clock)).toBe(upcoming ?? ordered.at(-1) ?? null);
			}
		}
	});
});
