import { it, expect } from 'vitest';
import { distributeSteps, previewProgression } from './progression.js';

const steps = ['a', 'b', 'c'].map((id) => ({ id, title: id, exerciseIds: [id], resourceIds: [], quizLineIds: [] }));
const lesson = { title: 'Calendar', startsAt: '', endsAt: '', recap: 'Keep', toDo: 'Keep' };
const lessons = [
	{ ...lesson, id: 'past', stepId: 'a', exerciseIds: ['a'] },
	{ ...lesson, id: 'one', stepId: 'b', exerciseIds: ['b', 'extra'] },
	{ ...lesson, id: 'cancelled', stepId: null, exerciseIds: [] },
	{ ...lesson, id: 'two', stepId: 'c', exerciseIds: ['c'] },
	{ ...lesson, id: 'three', stepId: null, exerciseIds: [] }
];
const slots = ['one', 'two', 'three'];

it('keeps the first selected date and respects earlier choices still in preview', () => {
	const flexible = lessons.filter((lesson) => lesson.id !== 'past');
	const collision = distributeSteps(steps, flexible, slots, 'c', 'one');
	expect(collision).toEqual({ c: 'one' });
	expect(previewProgression(steps, flexible, slots, collision).error).toMatch(/même créneau/);
	expect(distributeSteps(steps, flexible, slots, 'b', 'one', { a: 'two' })).toEqual({ b: 'one', c: 'three' });
});

it('shifts only requested course material, skipping unavailable dates and keeping custom notes and activities', () => {
	const choices = distributeSteps(steps, lessons, slots, 'a', 'two');
	expect(choices).toEqual({ b: 'two', c: 'three' });
	const result = previewProgression(steps, lessons, slots, choices);
	expect(result.changes?.map((c) => [c.lesson.id, c.step?.id, c.exercises])).toEqual([
		['one', undefined, ['extra']],
		['two', 'b', ['b']],
		['three', 'c', ['c']]
	]);
	expect(lessons[1]).toMatchObject({ stepId: 'b', exerciseIds: ['b', 'extra'], recap: 'Keep', toDo: 'Keep' });
	expect(distributeSteps(steps, lessons, slots, 'b', 'three')).toEqual({ b: 'three', c: '' });
	expect(previewProgression(steps, lessons, slots, { b: 'two' }).error).toMatch(/même créneau/);
	expect(previewProgression(steps, lessons, slots, { a: 'three' }).error).toMatch(/indisponible/);
	expect(previewProgression(steps, lessons, slots, { c: 'cancelled' }).error).toMatch(/indisponible/);
	expect(previewProgression(steps, lessons, slots, { b: 'one' }).changes).toEqual([]);
});

it.each(['one', 'three'])('detaches the last deselected exercise when the step is assigned to %s', (target) => {
	const edited = steps.map((step) => (step.id === 'b' ? { ...step, exerciseIds: [] } : step));
	const preview = previewProgression(edited, lessons, slots, { b: target }, steps);
	expect(preview.changes?.map(({ lesson, step, exercises }) => [lesson.id, step?.id, exercises])).toEqual(
		target === 'one'
			? [['one', 'b', ['extra']]]
			: [
					['one', undefined, ['extra']],
					['three', 'b', []]
				]
	);
});
