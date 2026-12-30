<script lang="ts">
	import { untrack } from 'svelte';
	import type { SuperForm } from 'sveltekit-superforms';
	import ColumnsIcon from '@lucide/svelte/icons/columns-3';
	import UserIcon from '@lucide/svelte/icons/user';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { assessmentStatusLabels } from '#lib/domain/grading.js';
	import type { OralWorkspaceData } from '#lib/domain/oral-defense.js';
	import { applyCommonScore, needsOralReview, oralProgress, type OralDraft } from '#lib/grading/oral-passage.js';
	import { scoreInputError } from '#lib/grading/score-draft.js';
	import CorrectionField from './CorrectionField.svelte';
	import OralScoreField from './OralScoreField.svelte';
	import OralRubricNotice from './OralRubricNotice.svelte';

	let { data, form, disabled }: { data: OralWorkspaceData; form: SuperForm<OralDraft, string>; disabled: boolean } =
		$props();
	const { form: draft } = untrack(() => form);
	const assessment = $derived(data.assessment);
	const group = $derived(data.participants.length > 1);
	let width = $state(0);
	let matrixWidth = $state(0);
	const scrollable = $derived(matrixWidth > width);
	let chosenView = $state<'group' | 'individual'>();
	const matrix = $derived(group && (chosenView ? chosenView === 'group' : width >= 576));
	let activeId = $state(untrack(() => data.participants[0].id));
	const active = $derived(
		Math.max(
			0,
			data.participants.findIndex((student) => student.id === activeId)
		)
	);
	const statusOptions = Object.entries(assessmentStatusLabels).map(([value, label]) => ({ value, label }));
	const progress = $derived($draft.students.map((student) => oralProgress(assessment, student)));
	let lineChoice = $state('');
	let commonPoints = $state('');
	let commonFeedback = $state('');
	const line = $derived(assessment.lines.find((item) => item.id === lineChoice) ?? assessment.lines[0]);
	const applyScore = () => {
		if (!line || disabled) return;
		const error = scoreInputError(commonPoints, line.maxPoints);
		if (error || !commonPoints.trim()) {
			commonFeedback = error ?? 'Saisissez les points à appliquer.';
			return;
		}
		const change = applyCommonScore($draft, line.id, commonPoints);
		if (change.studentIds.length) draft.set(change.draft);
		const names = data.participants
			.filter((student) => change.studentIds.includes(student.id))
			.map((student) => student.name);
		commonFeedback = names.length
			? `${line.label} · ${commonPoints} / ${line.maxPoints} pour ${names.join(', ')}.`
			: 'Aucune case vide pour ce critère parmi les étudiants présents.';
	};
</script>

<div bind:clientWidth={width} class="scoring flex min-w-0 flex-col gap-4">
	{#if group}
		<div
			class="grid grid-cols-2 items-stretch gap-1 rounded-control bg-muted p-1 sm:flex sm:flex-wrap"
			role="group"
			aria-label="Vue de notation"
		>
			<Button
				type="button"
				class="h-auto min-h-11 whitespace-normal"
				variant={matrix ? 'outline' : 'ghost'}
				aria-pressed={matrix}
				onclick={() => {
					chosenView = 'group';
				}}><ColumnsIcon class="hidden sm:inline-block" aria-hidden="true" />Grille du groupe</Button
			>
			<Button
				type="button"
				class="h-auto min-h-11 whitespace-normal"
				variant={matrix ? 'ghost' : 'outline'}
				aria-pressed={!matrix}
				onclick={() => {
					chosenView = 'individual';
				}}><UserIcon class="hidden sm:inline-block" aria-hidden="true" />Fiche par étudiant</Button
			>
		</div>
	{/if}
	{#snippet points(studentIndex: number, lineIndex: number, compact: boolean)}
		{@const student = data.participants[studentIndex]}
		{@const row = $draft.students[studentIndex]}
		<OralScoreField
			{form}
			{studentIndex}
			{lineIndex}
			line={assessment.lines[lineIndex]}
			studentName={student.name}
			absent={row.status.startsWith('absent_')}
			savedPoints={student.scores.find((score) => score.lineId === assessment.lines[lineIndex].id)?.points ?? null}
			required={row.status === 'graded'}
			{disabled}
			{compact}
		/>
	{/snippet}
	{#snippet outcome(index: number)}
		{@const student = data.participants[index]}
		{@const row = $draft.students[index]}
		{@const result = progress[index]}
		<div class="flex min-w-0 flex-col gap-3">
			<p class="text-sm text-muted-foreground tabular-nums">
				{#if result.mark !== null}<strong class="font-semibold text-foreground">{result.mark} /20</strong> ·
				{/if}{result.label}
			</p>
			<CorrectionField
				{form}
				id={`oral-status-${student.id}`}
				name={`students[${index}].status`}
				label={`Statut · ${student.name}`}
				{disabled}
				options={result.ready || row.status === 'graded'
					? statusOptions
					: statusOptions.filter((option) => option.value !== 'graded')}
				description={row.status === 'to_evaluate'
					? result.ready
						? 'Fiche complète. Choisissez Noté pour valider la note.'
						: 'Complétez les critères pour pouvoir choisir Noté.'
					: ''}
			/>
			{#if needsOralReview(student, row)}
				<Form.Field {form} name={`students[${index}].reviewed`}>
					<Form.Control id={`oral-review-${student.id}`}>
						{#snippet children({ props })}
							<div class="flex min-h-11 items-center gap-2">
								<input
									{...props}
									type="checkbox"
									checked={row.reviewed}
									{disabled}
									onchange={(event) => {
										const checked = event.currentTarget.checked;
										draft.update((value) => ({
											...value,
											students: value.students.map((person) =>
												person.studentId === student.id ? { ...person, reviewed: checked } : person
											)
										}));
										void form.validate(`students[${index}].reviewed`, { update: 'errors' });
									}}
								/>
								<Form.Label class="min-h-11 grow cursor-pointer"
									>J’ai vérifié la fiche de {student.name} avec le barème actuel</Form.Label
								>
							</div>
						{/snippet}
					</Form.Control>
					<Form.Description>Le barème a changé depuis la dernière correction.</Form.Description>
					<Form.FieldErrors />
				</Form.Field>
			{/if}
			<details class="min-w-0 border-t">
				<summary class="cursor-pointer py-3 text-sm font-medium wrap-anywhere"
					>{matrix ? `Observation privée · ${student.name}` : 'Observation privée'}</summary
				>
				<div class="pb-3">
					<CorrectionField
						{form}
						id={`oral-observation-${student.id}`}
						name={`students[${index}].observation`}
						label={`Observation privée pour ${student.name}`}
						{disabled}
						multiline
						maxlength={10000}
						description="Facultative, réservée à l’intervenant."
					/>
				</div>
			</details>
		</div>
	{/snippet}
	{#if group && !matrix}
		<div class="flex min-w-0 flex-wrap items-center gap-2">
			<Label for="oral-current-student">Fiche de</Label>
			<NativeSelect.Root id="oral-current-student" class="max-w-full" bind:value={activeId}>
				{#each data.participants as student (student.id)}<NativeSelect.Option value={student.id}
						>{student.name}</NativeSelect.Option
					>{/each}
			</NativeSelect.Root>
		</div>
	{/if}
	{#if !assessment.lines.length}<OralRubricNotice {data} />
	{:else if matrix}
		<!-- Keyboard users can scroll independently of the score fields in a wide grid. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="matrix-region min-w-0 overflow-x-auto rounded-control border"
			role={scrollable ? 'region' : undefined}
			aria-label={scrollable ? 'Défilement horizontal de la grille des critères' : undefined}
			tabindex={scrollable ? 0 : undefined}
		>
			<div bind:clientWidth={matrixWidth} style={`min-width: ${13 + data.participants.length * 8}rem`}>
				<Table.Root class="oral-matrix table-fixed">
					<caption class="sr-only">{assessment.title} · critères et points par étudiant</caption>
					<colgroup
						><col style="width:13rem" />{#each data.participants as student (student.id)}<col />{/each}</colgroup
					>
					<Table.Header
						><Table.Row
							><Table.Head scope="col">Critères</Table.Head>
							{#each data.participants as student (student.id)}<Table.Head scope="col" class="whitespace-normal"
									>{student.name}</Table.Head
								>{/each}
						</Table.Row></Table.Header
					>
					<Table.Body>
						{#each assessment.groups as section (section.id)}
							<Table.Row class="bg-muted"
								><Table.Head colspan={data.participants.length + 1} class="h-auto py-2 whitespace-normal"
									>{section.title}</Table.Head
								></Table.Row
							>
							{#each assessment.lines as criterion, lineIndex (criterion.id)}
								{#if criterion.groupId === section.id}
									<Table.Row
										><Table.Head scope="row" class="py-3 align-top whitespace-normal"
											>{criterion.label}
											{#if criterion.description}<span
													class="mt-1 block text-xs font-normal whitespace-pre-line text-muted-foreground"
													>{criterion.description}</span
												>{/if}
										</Table.Head>
										{#each data.participants as student, index (student.id)}<Table.Cell
												class="align-top whitespace-normal">{@render points(index, lineIndex, true)}</Table.Cell
											>{/each}
									</Table.Row>
								{/if}
							{/each}
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</div>
	{:else}
		{#each assessment.groups as section (section.id)}
			<fieldset class="min-w-0">
				<legend class="mb-2 text-base font-semibold wrap-anywhere">{section.title}</legend>
				<div class="divide-y">
					{#each assessment.lines as criterion, lineIndex (criterion.id)}
						{#if section.id === criterion.groupId}<div class="min-w-0 py-3">
								{@render points(active, lineIndex, false)}
							</div>{/if}
					{/each}
				</div>
			</fieldset>
		{/each}
	{/if}
	{#if group && line}
		<fieldset class="min-w-0 rounded-control bg-muted px-3 pb-3">
			<legend class="float-start w-full py-3 text-sm font-semibold">Points communs au groupe</legend>
			<div class="clear-both flex min-w-0 flex-wrap items-end gap-2">
				<div class="flex max-w-full min-w-0 grow basis-48 flex-col gap-1">
					<Label for="oral-common-line">Critère commun</Label>
					<NativeSelect.Root
						id="oral-common-line"
						class="w-full"
						value={line.id}
						{disabled}
						onchange={(event) => {
							lineChoice = event.currentTarget.value;
							commonFeedback = '';
							commonPoints = '';
						}}
					>
						{#each assessment.lines as criterion (criterion.id)}<NativeSelect.Option value={criterion.id}
								>{criterion.label}</NativeSelect.Option
							>{/each}
					</NativeSelect.Root>
				</div>
				<div class="flex flex-col gap-1">
					<Label for="oral-common-score">Points communs</Label>
					<Input
						id="oral-common-score"
						type="text"
						inputmode="numeric"
						autocomplete="off"
						class="h-11 w-24 text-end text-base tabular-nums"
						aria-describedby="oral-common-range"
						{disabled}
						bind:value={commonPoints}
					/>
				</div>
				<Button type="button" variant="outline" {disabled} onclick={applyScore}>Appliquer au groupe</Button>
			</div>
			<p id="oral-common-range" class="mt-2 text-xs text-muted-foreground">
				De 0 à {line.maxPoints} points, pour les cases vides des étudiants présents.
			</p>
			<p role="status" class="mt-1 text-sm wrap-anywhere">{commonFeedback}</p>
		</fieldset>
	{/if}
	{#if matrix}
		<section class="min-w-0">
			<h3 class="mb-3 text-base font-semibold">Décisions individuelles</h3>
			<div class="outcomes">
				{#each data.participants as student, index (student.id)}
					<div class="min-w-0 border-t pt-3">
						<h4 class="mb-2 font-semibold wrap-anywhere">{student.name}</h4>
						{@render outcome(index)}
					</div>
				{/each}
			</div>
		</section>
	{:else}{@render outcome(active)}{/if}
</div>

<style>
	.outcomes {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
		gap: 1rem;
	}
	.matrix-region :global([data-slot='table-container']) {
		overflow: visible;
	}
	.matrix-region :global(th),
	.matrix-region :global(td) {
		text-align: start;
		overflow-wrap: anywhere;
	}
	.scoring :global([data-slot='native-select']) {
		min-height: 2.75rem;
	}
</style>
