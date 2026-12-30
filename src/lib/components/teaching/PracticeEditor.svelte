<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { SuperForm } from 'sveltekit-superforms';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import type { ModuleEditorInput } from './module-editor-input.js';
	import EditorFields from './EditorFields.svelte';
	import { getCourseRemoval } from './course-removal.js';
	const requestRemoval = getCourseRemoval();
	let { form, index }: { form: SuperForm<ModuleEditorInput, string>; index: number } = $props();
	const { form: data } = untrack(() => form);
	const exercise = $derived($data.studentContent.exercises[index]);
	const rows = $derived(($data.studentContent.exercises[index]?.practice ?? []).map((q) => ({ ...q })));
	async function add() {
		const id = crypto.randomUUID();
		$data.studentContent.exercises[index].practice = [
			...rows,
			{ id, prompt: '', answer: '', alternatives: [''], explanation: '' }
		];
		await tick();
		document.getElementById('question-' + id)?.focus();
	}
</script>

{#if exercise}
	<details class="rounded-container border px-4">
		<summary class="min-h-11 cursor-pointer py-3 text-sm font-medium"
			>Quiz d’entraînement · {rows.length} question{rows.length > 1 ? 's' : ''}</summary
		>
		<Form.Fieldset {form} name={`studentContent.exercises[${index}].practice`} class="min-w-0 gap-4 pb-4">
			<Form.Legend class="sr-only">Entraînement public</Form.Legend>
			<Form.Description
				>Les bonnes réponses et les explications sont publiques dès le partage. Gardez les questions des évaluations
				notées dans Quiz.</Form.Description
			>
			{#each rows as row, i (row.id)}
				{@const path = `studentContent.exercises[${index}].practice[${i}]` as const}
				<Form.Fieldset {form} name={path} class="min-w-0 gap-3 border-t pt-4">
					<Form.Legend>Question {i + 1}</Form.Legend>
					<EditorFields
						{form}
						name={`${path}.prompt`}
						id={'question-' + row.id}
						label="Énoncé de la question"
						maxlength={2000}
						required
						multiline
						compact
					/>
					<EditorFields
						{form}
						name={`${path}.answer`}
						id={'answer-' + row.id}
						label="Bonne réponse"
						maxlength={500}
						required
					/>
					<Form.Fieldset {form} name={`${path}.alternatives`} class="gap-2">
						<Form.Legend class="sr-only">Autres choix</Form.Legend>
						{#each ['B', 'C', 'D', 'E'].slice(0, row.alternatives.length) as letter, j (letter)}
							<EditorFields
								{form}
								name={`${path}.alternatives[${j}]`}
								id={row.id + '-choice-' + j}
								label={'Autre choix ' + (j + 1)}
								maxlength={500}
								required
								element
							/>
						{/each}
						<Form.FieldErrors />
						<div class="flex flex-wrap gap-2">
							{#if row.alternatives.length < 4}<Button
									type="button"
									variant="outline"
									onclick={() => {
										$data.studentContent.exercises[index].practice![i].alternatives = [...row.alternatives, ''];
									}}>Ajouter un choix</Button
								>{/if}
							{#if row.alternatives.length > 1}<Button
									type="button"
									variant="ghost"
									onclick={(e) =>
										requestRemoval({
											trigger: e.currentTarget,
											title: 'Retirer le dernier choix ?',
											description: 'Les autres réponses seront conservées.',
											returnId: row.id + '-choice-0',
											remove: () => {
												$data.studentContent.exercises[index].practice![i].alternatives = row.alternatives.slice(0, -1);
											}
										})}>Retirer le dernier choix</Button
								>{/if}
						</div>
					</Form.Fieldset>
					<EditorFields
						{form}
						name={`${path}.explanation`}
						id={'explain-' + row.id}
						label="Explication après la réponse"
						maxlength={2000}
						required
						multiline
						compact
					/>
					<Button
						type="button"
						variant="destructive-ghost"
						class="self-start"
						onclick={(e) =>
							requestRemoval({
								trigger: e.currentTarget,
								title: 'Retirer la question ' + (i + 1) + ' ?',
								description: 'La question, ses choix et son explication seront retirés de cet exercice.',
								returnId: 'add-question-' + exercise.id,
								remove: () => {
									$data.studentContent.exercises[index].practice = rows.filter((q) => q.id !== row.id);
								}
							})}>Retirer cette question</Button
					>
					<Form.FieldErrors />
				</Form.Fieldset>
			{/each}
			<Button
				id={'add-question-' + exercise.id}
				type="button"
				class="self-start"
				variant="outline"
				disabled={rows.length >= 12}
				onclick={add}>Ajouter une question</Button
			>
			<Form.FieldErrors />
		</Form.Fieldset>
	</details>
{/if}
