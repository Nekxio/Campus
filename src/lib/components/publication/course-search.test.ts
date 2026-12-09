import { expect, it } from 'vitest';
import type { PublicationSnapshot } from '#lib/domain/publication.js';
import { courseSearchEntries, matchCourseEntries } from './course-search.js';

const searchCourse = (source: PublicationSnapshot, query: string) =>
	matchCourseEntries(courseSearchEntries(source), query);

const exercise = {
	id: crypto.randomUUID(),
	title: 'Composants',
	instructions: 'Décrire une fenêtre.',
	solution: 'Texte du corrigé',
	code: ''
};
const snapshot: PublicationSnapshot = {
	version: 2,
	title: 'Interface',
	description: 'Exemple',
	className: 'Fictive',
	academicYear: '2026-2027',
	objectives: ['Identifier les repères'],
	resources: [],
	rubric: [],
	deadlines: [],
	recap: '',
	toDo: '',
	lessonNotes: [],
	studentContent: { exercises: [exercise], instructions: '', projectInstructions: '' }
};

it('finds a public exercise from its statement without a lesson and opens its exact reader destination', () => {
	expect(searchCourse(snapshot, 'decrire fenetre')).toEqual([
		{ title: 'Composants', kind: 'Exercice', destination: { tab: 'supports', exercise: exercise.id } }
	]);
	expect(searchCourse(snapshot, 'reperes')[0].destination).toEqual({ tab: 'objectives' });
});

it('only indexes displayed student fields and does not reveal solution text in discovery', () => {
	const withExtra = { ...snapshot, preparation: { framing: 'Confidentiel' }, notes: 'Privées' };
	expect(searchCourse(withExtra, 'confidentiel')).toEqual([]);
	expect(searchCourse(withExtra, 'privées')).toEqual([]);
	expect(searchCourse(snapshot, 'du corrigé')).toEqual([]);
	expect(searchCourse(snapshot, '  ')).toEqual([]);
});
