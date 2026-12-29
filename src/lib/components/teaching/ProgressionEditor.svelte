<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { SuperForm } from 'sveltekit-superforms';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { currentAcademicYear } from '#lib/domain/academic-year.js';
	import { distributeSteps, previewProgression } from '#lib/domain/progression.js';
	import { fromDateInput, formatLessonDate } from '#lib/teaching/calendar.js';
	import type { EditorData, LessonDraft } from '#lib/teaching/types.js';
	import type { ModuleEditorInput } from './module-editor-input.js';
	import { getCourseRemoval } from './course-removal.js';
	import EditorFields from './EditorFields.svelte';
	import StudentResourceChoices from './StudentResourceChoices.svelte';

	let {
		form,
		quizzes = [],
		managed = [],
		year
	}: {
		form: SuperForm<ModuleEditorInput, string>;
		quizzes?: EditorData['planQuizzes'];
		managed?: EditorData['managedLessons'];
		year?: string;
	} = $props();
	const { form: data } = untrack(() => form);
	const requestRemoval = getCourseRemoval();
	// Superforms can update a nested field without replacing its parent array.
	const steps = $derived($data.preparation.progression.map((step) => ({ ...step })));
	const lessons = $derived(($data.contexts[0]?.lessons ?? []).map((lesson) => ({ ...lesson })));
	const dates = $derived(lessons.toSorted((a, b) => a.startsAt.localeCompare(b.startsAt)));
	const unavailable = $derived(new Set(managed.filter((m) => m.status !== 'active').map((m) => m.id)));
	const slotDate = (lesson: LessonDraft) => {
		try {
			return fromDateInput(lesson.startsAt);
		} catch {
			return '';
		}
	};
	const slots = $derived(
		year !== currentAcademicYear()
			? []
			: dates.flatMap((lesson) => {
					const date = slotDate(lesson);
					if (
						!date ||
						Date.parse(date) <= Date.now() ||
						currentAcademicYear(new Date(date)) !== year ||
						unavailable.has(lesson.id)
					)
						return [];
					return [{ id: lesson.id, label: formatLessonDate(date) + ' · ' + lesson.title }];
				})
	);
	const slotIds = $derived(slots.map((l) => l.id));
	const current = $derived(new Map(lessons.map((l) => [l.stepId, l])));
	const exercises = $derived($data.studentContent.exercises.map((e) => ({ id: e.id, label: e.title })));
	const quizOptions = $derived(quizzes.map((q) => ({ id: q.id, label: q.title })));
	let choices = $state<Record<string, string>>({});
	let exerciseEdits = $state<Record<string, string[]>>({});
	let expanded = $state<Record<string, boolean>>({});
	let announcement = $state('');
	const proposedSteps = $derived(
		steps.map((step) => (exerciseEdits[step.id] ? { ...step, exerciseIds: exerciseEdits[step.id] } : step))
	);
	const proposal = $derived(previewProgression(proposedSteps, lessons, slotIds, choices, steps));
	const hasExerciseEdits = $derived(Object.keys(exerciseEdits).length > 0);
	const unplanned = $derived(steps.filter((step) => !(choices[step.id] ?? current.get(step.id)?.id)).length);
	const dateLabel = (lesson: LessonDraft) => {
		const date = slotDate(lesson);
		return date ? formatLessonDate(date) : 'Date à vérifier';
	};
	const newStep = (lesson?: LessonDraft) => ({
		id: crypto.randomUUID(),
		title: lesson?.title ?? '',
		exerciseIds: [...(lesson?.exerciseIds ?? [])],
		resourceIds: [],
		quizLineIds: lesson ? quizzes.filter((q) => q.lessonId === lesson.id).map((q) => q.id) : []
	});
	async function add() {
		const step = newStep();
		$data.preparation.progression = [...steps, step];
		await tick();
		document.getElementById('step-' + step.id)?.focus();
	}
	function move(index: number, to: number) {
		const ordered = [...steps];
		ordered.splice(to, 0, ...ordered.splice(index, 1));
		$data.preparation.progression = ordered;
		cancel();
	}
	function cancel() {
		choices = {};
		exerciseEdits = {};
	}
	function apply() {
		if (!proposal.changes) return;
		const changes = new Map(proposal.changes.map((c) => [c.lesson.id, c]));
		$data = {
			...$data,
			preparation: { ...$data.preparation, progression: proposedSteps },
			contexts: $data.contexts.map((context, index) =>
				index === 0
					? {
							...context,
							lessons: lessons.map((lesson) => {
								const change = changes.get(lesson.id);
								return change ? { ...lesson, stepId: change.step?.id ?? null, exerciseIds: change.exercises } : lesson;
							})
						}
					: context
			)
		};
		cancel();
		announcement = 'Répartition appliquée au planning. Les horaires et les échéances restent inchangés.';
	}
</script>

<Form.Fieldset {form} name="preparation.progression" class="min-w-0 gap-4 border-b pb-6">
	<Form.Legend variant="panel">Progression du cours</Form.Legend>
	<Form.Description
		>Préparez vos séances sans date. Cette progression privée reste disponible d’une année à l’autre.</Form.Description
	>
	{#each proposedSteps as step, index (step.id)}
		{@const assigned = current.get(step.id)}
		<div class="min-w-0 space-y-3 border-t pt-4">
			<div class="flex items-end gap-2">
				<div class="min-w-0 flex-1">
					<EditorFields
						{form}
						name={`preparation.progression[${index}].title`}
						id={'step-' + step.id}
						label={'Séance ' + (index + 1)}
						maxlength={200}
						required
						element
					/>
				</div>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-11"
					aria-label={'Monter la séance ' + (index + 1)}
					disabled={!index}
					onclick={() => move(index, index - 1)}><ArrowUp aria-hidden="true" /></Button
				>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-11"
					aria-label={'Descendre la séance ' + (index + 1)}
					disabled={index === steps.length - 1}
					onclick={() => move(index, index + 1)}><ArrowDown aria-hidden="true" /></Button
				>
			</div>
			<details bind:open={expanded[step.id]}>
				<summary class="min-h-11 cursor-pointer py-3 text-sm font-medium"
					>Contenus associés · {step.exerciseIds.length + step.resourceIds.length + step.quizLineIds.length}<span
						class="sr-only"
					>
						pour la séance {index + 1}</span
					></summary
				>
				{#if expanded[step.id]}<div class="space-y-4 pb-2">
						<StudentResourceChoices
							{form}
							name={`preparation.progression[${index}].exerciseIds`}
							label="Exercices"
							resources={exercises}
							selected={step.exerciseIds}
							onchange={(ids) => {
								if (assigned && slotIds.includes(assigned.id)) {
									// Keep the applied exercises in the form until the new selection is confirmed.
									exerciseEdits[step.id] = ids;
									choices[step.id] ??= assigned.id;
								} else {
									$data.preparation.progression[index].exerciseIds = ids;
								}
							}}
						/>
						<StudentResourceChoices
							{form}
							name={`preparation.progression[${index}].resourceIds`}
							label="Supports"
							resources={$data.resources}
							selected={step.resourceIds}
							onchange={(ids) => {
								$data.preparation.progression[index].resourceIds = ids;
							}}
						/>
						<StudentResourceChoices
							{form}
							name={`preparation.progression[${index}].quizLineIds`}
							label="Quiz associés au barème"
							description="Raccourcis privés. La date choisie dans chaque quiz reste prioritaire."
							resources={[
								...quizOptions,
								...step.quizLineIds
									.filter((id) => !quizOptions.some((q) => q.id === id))
									.map((id) => ({ id, label: 'Quiz indisponible' }))
							]}
							selected={step.quizLineIds}
							onchange={(ids) => {
								$data.preparation.progression[index].quizLineIds = ids;
							}}
						/>
						{#if !exercises.length && !$data.resources.length && !quizzes.length}<p
								class="text-sm text-muted-foreground"
							>
								Ajoutez des supports, des exercices ou des quiz au cours pour les retrouver ici.
							</p>{/if}
						{#if !assigned}<Button
								type="button"
								variant="destructive-ghost"
								onclick={(e) =>
									requestRemoval({
										trigger: e.currentTarget,
										title: 'Retirer cette séance de la progression ?',
										description: 'Les contenus du cours et le calendrier seront conservés.',
										privateOnly: true,
										returnId: 'add-step',
										remove: () => {
											$data.preparation.progression = steps.filter((s) => s.id !== step.id);
											cancel();
										}
									})}>Retirer de la progression</Button
							>{/if}
					</div>{/if}
			</details>
			{#if assigned && !slotIds.includes(assigned.id)}
				<p class="text-sm text-muted-foreground">{dateLabel(assigned)} · Créneau conservé</p>
			{:else if slots.length}
				{@const selected = choices[step.id] ?? assigned?.id ?? ''}
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					<NativeSelect.Root
						aria-label={'Créneau de la séance ' + (index + 1)}
						class="min-w-0 flex-1 basis-52 [&_select]:min-h-11"
						value={selected}
						onchange={(event) => {
							choices[step.id] = event.currentTarget.value;
							announcement = '';
						}}
					>
						<NativeSelect.Option value="">À planifier</NativeSelect.Option>
						{#each slots as slot (slot.id)}<NativeSelect.Option value={slot.id}>{slot.label}</NativeSelect.Option
							>{/each}
					</NativeSelect.Root>
					{#if index < steps.length - 1 && selected}
						<Button
							variant="link"
							class="px-0"
							type="button"
							onclick={() => {
								choices = { ...choices, ...distributeSteps(steps, lessons, slotIds, step.id, selected, choices) };
								announcement = '';
							}}>Répartir la suite</Button
						>
					{/if}
				</div>
			{/if}
		</div>
	{/each}
	<Form.FieldErrors />
	<div class="flex flex-wrap gap-2">
		<Button id="add-step" variant="outline" type="button" disabled={steps.length >= 200} onclick={add}
			>Ajouter à la progression</Button
		>
		{#if !steps.length && dates.some((l) => !unavailable.has(l.id))}
			<Button
				variant="outline"
				type="button"
				onclick={() => {
					$data.preparation.progression = dates.filter((l) => !unavailable.has(l.id)).map(newStep);
				}}>Reprendre le planning sans les dates</Button
			>
		{/if}
	</div>
	{#if steps.length && !slots.length}
		<p class="text-sm text-muted-foreground">
			Ajoutez ou importez les créneaux à venir de cette année pour y répartir vos séances.
		</p>
	{:else if steps.length}
		<p class="text-sm text-muted-foreground">
			Choisissez une date, puis « Répartir la suite » pour décaler les séances suivantes. Les dates passées et les
			créneaux indisponibles sont exclus.
		</p>
	{/if}
	{#if proposal.error || proposal.changes?.length || hasExerciseEdits}
		<div class="space-y-3 rounded-container bg-accent p-4 text-sm">
			<h3 class="font-semibold">Vérifier la répartition</h3>
			{#if proposal.error}<p role="alert">{proposal.error}</p>
			{:else if proposal.changes}
				<ul class="divide-y">
					{#each proposal.changes as change (change.lesson.id)}
						<li class="py-2 wrap-anywhere">
							<strong>{dateLabel(change.lesson)}</strong> · {steps.find((s) => s.id === change.lesson.stepId)?.title ??
								'Libre'} → {change.step?.title ?? 'Libre'}
							{#if change.exercises.length}<p>
									{exercises
										.filter((e) => change.exercises.includes(e.id))
										.map((e) => e.label)
										.join(' · ')}
								</p>{/if}
						</li>
					{/each}
				</ul>
				{#if unplanned}<p class="font-medium">
						{unplanned === 1 ? '1 séance reste à planifier' : unplanned + ' séances restent à planifier'}.
					</p>{/if}
				<p>
					Appliquez la répartition pour mettre à jour les exercices. Les horaires, les notes et les échéances restent
					inchangés.
				</p>
			{/if}
			<div class="flex flex-wrap gap-2">
				<Button type="button" disabled={!!proposal.error} onclick={apply}>Appliquer au planning</Button>
				<Button type="button" variant="ghost" onclick={cancel}>Annuler la répartition</Button>
			</div>
		</div>
	{:else if announcement}<p role="status" class="text-sm">{announcement}</p>{/if}
</Form.Fieldset>
