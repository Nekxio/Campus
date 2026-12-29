<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { SuperForm } from 'sveltekit-superforms';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { publicationSections } from '#lib/domain/publication.js';
	import type { EditorData } from '#lib/teaching/types.js';
	import EditorFields from './EditorFields.svelte';
	import StudentResourceChoices from './StudentResourceChoices.svelte';
	import { readerEditorChoices } from './reader-editor-input.js';
	import type { ModuleEditorInput } from './module-editor-input.js';
	import { getCourseRemoval } from './course-removal.js';

	const requestRemoval = getCourseRemoval();
	let {
		form,
		assessments
	}: { form: SuperForm<ModuleEditorInput, string>; assessments: NonNullable<EditorData['dossierAssessments']> } =
		$props();
	const { form: data } = untrack(() => form);
	const choices = $derived(readerEditorChoices($data, assessments));
	const legacyLesson = (value: string) => value.startsWith('lesson:') || value === 'tab:suivi';
	const retiredOption = (value: string) =>
		legacyLesson(value) ? [{ value, label: 'Ancien renvoi de séance (indisponible)' }] : [];
	const sourceOptions = $derived([
		{ value: '', label: 'Choisir un élément' },
		...choices.sources.filter(({ value }) => !legacyLesson(value))
	]);
	const destinationOptions = $derived([
		{ value: '', label: 'Choisir une destination' },
		...publicationSections.map(({ id, label }) => ({ value: `tab:${id}`, label })),
		{ value: 'tab:objectives', label: 'Objectifs du cours' },
		{ value: 'exerciseAnchor', label: 'Exercice identifié par une ancre' },
		...choices.targets.filter(({ value }) => !legacyLesson(value))
	]);
	const dossierSections = [
		{ value: '', label: 'Ouverture du dossier' },
		{ value: 'consignes', label: 'Consignes' },
		{ value: 'bareme', label: 'Barème' },
		{ value: 'remise', label: 'Remise' },
		{ value: 'fichiers', label: 'Fichiers' }
	];

	const add = async () => {
		const id = crypto.randomUUID();
		$data.readerSettings.links = [
			...$data.readerSettings.links,
			{ id, source: '', sourceAnchor: '', label: '', destination: '', anchor: '', section: '' }
		];
		await tick();
		document.getElementById(`reader-link-${id}-source`)?.focus();
	};
	const remove = (id: string) => {
		$data.readerSettings.links = $data.readerSettings.links.filter((link) => link.id !== id);
	};
</script>

<Form.Fieldset {form} name="readerSettings" class="flex min-w-0 flex-col gap-6 border-t pt-6">
	<Form.Legend variant="panel">Présentation du cours</Form.Legend>
	<StudentResourceChoices
		{form}
		name="readerSettings.hiddenResourceIds"
		label="Ressources à masquer"
		description="Les supports cochés seront masqués à la prochaine publication. Ils restent dans Préparer."
		resources={$data.resources}
		selected={$data.readerSettings.hiddenResourceIds}
		onchange={(ids) => ($data.readerSettings.hiddenResourceIds = ids)}
	/>
	<Form.Fieldset {form} name="readerSettings.links" class="flex min-w-0 flex-col gap-4">
		<Form.Legend>Renvois dans le cours</Form.Legend>
		{#if sourceOptions.length === 1}
			<Form.Description>Ajoutez d’abord un exercice ou un dossier.</Form.Description>
		{/if}
		{#each $data.readerSettings.links as row, index (row.id)}
			<Form.Fieldset {form} name={`readerSettings.links[${index}]`} class="flex min-w-0 flex-col gap-4 border-t pt-4">
				<Form.Legend variant="item">{row.label.trim() || 'Nouveau renvoi'}</Form.Legend>
				<div class="grid gap-4 sm:grid-cols-2">
					<EditorFields
						{form}
						name={`readerSettings.links[${index}].source`}
						id={`reader-link-${row.id}-source`}
						label="Afficher dans"
						options={[...sourceOptions, ...retiredOption(row.source)]}
						required
					/>
					<EditorFields
						{form}
						name={`readerSettings.links[${index}].label`}
						id={`reader-link-${row.id}-label`}
						label="Texte du renvoi"
						required
						maxlength={200}
					/>
					{#if row.source.startsWith('dossier:')}
						<EditorFields
							{form}
							name={`readerSettings.links[${index}].sourceAnchor`}
							id={`reader-link-${row.id}-source-anchor`}
							label="Ancre d’origine"
							description="Laissez vide pour afficher le renvoi au début du dossier."
							required={false}
							maxlength={96}
						/>
					{/if}
					<EditorFields
						{form}
						name={`readerSettings.links[${index}].destination`}
						id={`reader-link-${row.id}-destination`}
						label="Destination"
						options={[...destinationOptions, ...retiredOption(row.destination)]}
						required
					/>
					{#if row.destination.startsWith('dossier:')}
						<EditorFields
							{form}
							name={`readerSettings.links[${index}].section`}
							id={`reader-link-${row.id}-section`}
							label="Partie du dossier"
							options={dossierSections}
						/>
					{/if}
					{#if row.destination && row.destination !== 'tab:objectives'}
						<EditorFields
							{form}
							name={`readerSettings.links[${index}].anchor`}
							id={`reader-link-${row.id}-anchor`}
							label="Ancre de destination"
							description="Sans le signe #."
							required={row.destination === 'exerciseAnchor'}
							maxlength={96}
						/>
					{/if}
				</div>
				<Button
					type="button"
					variant="destructive-outline"
					class="min-h-11 self-start"
					aria-haspopup="dialog"
					onclick={(event) =>
						requestRemoval({
							trigger: event.currentTarget,
							title: row.label ? `Retirer « ${row.label} » ?` : 'Retirer ce renvoi ?',
							description: 'Seul le renvoi sera supprimé. Le contenu de destination sera conservé.',
							returnId: sourceOptions.length > 1 ? 'add-course-link' : 'course-reader-settings',
							remove: () => remove(row.id)
						})}
				>
					Retirer ce renvoi
				</Button>
				<Form.FieldErrors />
			</Form.Fieldset>
		{/each}
		<Button
			type="button"
			variant="outline"
			class="min-h-11 w-full self-start sm:w-fit"
			id="add-course-link"
			disabled={sourceOptions.length === 1}
			onclick={add}
		>
			Ajouter un renvoi
		</Button>
		<Form.FieldErrors />
	</Form.Fieldset>
</Form.Fieldset>
