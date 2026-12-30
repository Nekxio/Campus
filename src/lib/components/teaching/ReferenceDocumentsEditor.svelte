<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import type { SuperForm } from 'sveltekit-superforms';
	import type { ModuleEditorInput } from './module-editor-input.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import EditorFields from './EditorFields.svelte';

	let { form }: { form: SuperForm<ModuleEditorInput, string> } = $props();
	const { form: data } = untrack(() => form);
	const documents = $derived($data.studentContent.referenceDocuments ?? []);
	const initiallyAbsent = untrack(() => $data.studentContent.referenceDocuments === undefined);
	const untouched = new SvelteSet<string>();
	let addButton = $state<HTMLButtonElement | null>(null);
	const newSection = () => ({ id: 'section-' + crypto.randomUUID(), markdown: '## Titre de la section\n' });
	const addDocument = async () => {
		const id = crypto.randomUUID();
		untouched.add(id);
		$data.studentContent.referenceDocuments = [
			...documents,
			{ id, title: '', semester: 'S1', status: 'draft', sections: [newSection()] }
		];
		await tick();
		document.getElementById('document-' + id + '-title')?.focus();
	};
	const cancelAddition = async (id: string) => {
		if (!untouched.delete(id)) return;
		const remaining = documents.filter((item) => item.id !== id);
		$data.studentContent.referenceDocuments = !remaining.length && initiallyAbsent ? undefined : remaining;
		await tick();
		addButton?.focus();
	};
	const addSection = async (id: string) => {
		untouched.delete(id);
		const section = newSection();
		$data.studentContent.referenceDocuments = documents.map((item) =>
			item.id === id ? { ...item, sections: [...item.sections, section] } : item
		);
		await tick();
		document.getElementById('document-' + id + '-' + section.id)?.focus();
	};
</script>

<Form.Fieldset {form} name="studentContent.referenceDocuments" class="max-w-full min-w-0 gap-4">
	<Form.Legend variant="item">Documents de référence</Form.Legend>
	{#if documents.length}
		<Form.Description>Seuls les documents destinés à la page étudiante peuvent être publiés.</Form.Description>
	{/if}
	{#each documents as item, index (item.id)}
		<Form.Fieldset
			{form}
			name={`studentContent.referenceDocuments[${index}]`}
			oninput={() => untouched.delete(item.id)}
			class="max-w-full min-w-0 gap-4 border-t pt-4 [&_textarea]:max-w-full [&_textarea]:min-w-0 [&_textarea]:wrap-anywhere"
		>
			<Form.Legend>{item.title || 'Nouveau document'}</Form.Legend>
			<EditorFields
				{form}
				name={`studentContent.referenceDocuments[${index}].title`}
				label="Titre du document"
				id={'document-' + item.id + '-title'}
				maxlength={200}
				required
			/>
			{#if untouched.has(item.id) && !item.title}
				<Button
					type="button"
					class="w-full self-start sm:w-fit"
					variant="ghost"
					onclick={() => cancelAddition(item.id)}
				>
					Annuler l’ajout du document
				</Button>
			{/if}
			<div class="grid gap-3 sm:grid-cols-2">
				<EditorFields
					{form}
					name={`studentContent.referenceDocuments[${index}].semester`}
					label="Semestre du document"
					id={'document-' + item.id + '-semester'}
					options={[
						{ value: 'S1', label: 'Semestre 1' },
						{ value: 'S2', label: 'Semestre 2' }
					]}
				/>
				<EditorFields
					{form}
					name={`studentContent.referenceDocuments[${index}].status`}
					label="Destination du document"
					id={'document-' + item.id + '-status'}
					options={[
						{ value: 'draft', label: 'Privé' },
						{ value: 'published', label: 'Page étudiante' }
					]}
				/>
			</div>
			{#each item.sections as section, sectionIndex (section.id)}
				<EditorFields
					{form}
					name={`studentContent.referenceDocuments[${index}].sections[${sectionIndex}].markdown`}
					label={'Section ' + (sectionIndex + 1)}
					id={'document-' + item.id + '-' + section.id}
					description="Commencez par un titre Markdown, par exemple ## Introduction."
					maxlength={20000}
					multiline
					required
				/>
			{/each}
			<Button
				type="button"
				class="w-full self-start sm:w-fit"
				variant="outline"
				disabled={!addButton || item.sections.length >= 50}
				onclick={() => addSection(item.id)}>Ajouter une section</Button
			>
		</Form.Fieldset>
	{/each}
	<Button
		type="button"
		bind:ref={addButton}
		variant="outline"
		class="w-full self-start sm:w-fit"
		disabled={!addButton || documents.length >= 100}
		onclick={addDocument}>Ajouter un document de référence</Button
	>
	<Form.FieldErrors />
</Form.Fieldset>
