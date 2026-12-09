<script lang="ts">
	import { untrack } from 'svelte';
	import type { SuperForm } from 'sveltekit-superforms';
	import type { ModuleEditorInput } from './module-editor-input.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import EditorFields from './EditorFields.svelte';

	let { form }: { form: SuperForm<ModuleEditorInput, string> } = $props();
	const { form: data } = untrack(() => form);
	const documents = $derived($data.studentContent.referenceDocuments ?? []);
	const newSection = () => ({ id: 'section-' + crypto.randomUUID(), markdown: '## Titre de la section\n' });
	const addDocument = () => {
		$data.studentContent.referenceDocuments = [
			...documents,
			{ id: crypto.randomUUID(), title: '', semester: 'S1', status: 'draft', sections: [newSection()] }
		];
	};
	const addSection = (id: string) => {
		$data.studentContent.referenceDocuments = documents.map((item) =>
			item.id === id ? { ...item, sections: [...item.sections, newSection()] } : item
		);
	};
</script>

<Form.Fieldset {form} name="studentContent.referenceDocuments" class="gap-4">
	<Form.Legend variant="item">Documents de référence</Form.Legend>
	<Form.Description>Rédigez les documents du cours. Un document privé reste réservé à l’enseignant.</Form.Description>
	{#each documents as item, index (item.id)}
		<Form.Fieldset {form} name={`studentContent.referenceDocuments[${index}]`} class="gap-4 border-t pt-4">
			<Form.Legend>{item.title || 'Nouveau document'}</Form.Legend>
			<EditorFields
				{form}
				name={`studentContent.referenceDocuments[${index}].title`}
				label="Titre du document"
				id={'document-' + item.id + '-title'}
				maxlength={200}
				required
			/>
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
				class="self-start"
				variant="outline"
				disabled={item.sections.length >= 50}
				onclick={() => addSection(item.id)}>Ajouter une section</Button
			>
		</Form.Fieldset>
	{/each}
	<Button type="button" variant="outline" class="self-start" disabled={documents.length >= 100} onclick={addDocument}
		>Ajouter un document de référence</Button
	>
	<Form.FieldErrors />
</Form.Fieldset>
