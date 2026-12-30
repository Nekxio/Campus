import type { PlanStep } from './contracts.js';
import type { LessonDraft } from '../teaching/types.js';

// The proposed dates stay outside the autosaving form until the teacher accepts the whole change.
export function previewProgression(
	steps: PlanStep[],
	lessons: LessonDraft[],
	available: string[],
	choices: Record<string, string>,
	previousSteps = steps
) {
	const slots = new Set(available);
	const current = new Map(lessons.map((l) => [l.stepId, l.id]));
	const targets = new Map<string, PlanStep>();
	const moved = new Set<string>();
	const removedExercises = new Set<string>();
	const previousExercisesByStep = new Map(previousSteps.map((step) => [step.id, new Set(step.exerciseIds)]));
	for (const step of steps) {
		const before = current.get(step.id) ?? '';
		const after = choices[step.id] ?? before;
		if (after && targets.has(after))
			return { error: 'Deux séances occupent le même créneau. Choisissez deux dates différentes.' };
		if (after) targets.set(after, step);
		if (choices[step.id] === undefined) continue;
		if ((before && !slots.has(before)) || (after && !slots.has(after)))
			return { error: 'Un créneau est indisponible. Vérifiez le planning.' };
		if (!after && !before) continue;
		moved.add(step.id);
		for (const id of step.exerciseIds) removedExercises.add(id);
	}
	const changes: { lesson: LessonDraft; step?: PlanStep; exercises: string[] }[] = [];
	for (const lesson of lessons) {
		const step = targets.get(lesson.id);
		const ids = lesson.exerciseIds ?? [];
		const previousStep =
			lesson.stepId && moved.has(lesson.stepId) ? previousExercisesByStep.get(lesson.stepId) : undefined;
		const exercises = ids.filter((id) => !removedExercises.has(id) && !previousStep?.has(id));
		if (step && moved.has(step.id)) exercises.push(...step.exerciseIds);
		if (
			step?.id === (lesson.stepId ?? undefined) &&
			ids.length === exercises.length &&
			ids.every((id) => exercises.includes(id))
		)
			continue;
		if (!slots.has(lesson.id))
			return { error: 'Un exercice appartient déjà à une séance passée ou indisponible. Vérifiez la progression.' };
		changes.push({ lesson, step, exercises });
	}
	return { changes };
}

export function distributeSteps(
	steps: PlanStep[],
	lessons: LessonDraft[],
	slots: string[],
	startId: string,
	firstSlot: string,
	choices: Record<string, string> = {}
) {
	const start = steps.findIndex((s) => s.id === startId);
	const first = slots.indexOf(firstSlot);
	if (start < 0 || first < 0) return {};
	const planned = new Map(lessons.map((l) => [l.stepId, l.id]));
	const movable = steps.slice(start).filter((s) => !planned.has(s.id) || slots.includes(planned.get(s.id)!));
	const untouched = new Set(steps.slice(0, start).map((s) => choices[s.id] ?? planned.get(s.id)));
	const dates = [firstSlot, ...slots.slice(first + 1).filter((id) => !untouched.has(id))];
	return Object.fromEntries(movable.map((s, i) => [s.id, dates[i] ?? '']));
}
