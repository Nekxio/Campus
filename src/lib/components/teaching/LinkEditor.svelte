<script lang="ts">
	import { untrack } from 'svelte';
	import type { SuperForm } from 'sveltekit-superforms';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import type { ModuleEditorInput } from './module-editor-input.js';
	import EditorFields from './EditorFields.svelte';

	let { form, student = false }: { form: SuperForm<ModuleEditorInput, string>; student?: boolean } = $props();
	// The keyed editor owns one stable Superform instance for its lifetime.
	const { form: formData } = untrack(() => form);
	// Fresh display snapshots propagate child-field writes from the Superforms store.
	const rows = $derived(
		(student ? $formData.resources : $formData.preparation.sourceLinks).map(({ id, label }) => ({
			id,
			label
		}))
	);
	const prefix = $derived(student ? 'resources' : 'preparation.sourceLinks');
	const limit = $derived(student ? 200 : 100);
	const kinds = [
		{ value: 'course', label: 'Support du cours' },
		{ value: 'instructions', label: 'Consignes' },
		{ value: 'rubric', label: 'Grille d’évaluation' },
		{ value: 'resource', label: 'Ressource complémentaire' }
	];
	function addLink() {
		if (rows.length >= limit) return;
		const row = { id: crypto.randomUUID(), label: '', url: '' };
		formData.update((data) =>
			student
				? { ...data, resources: [...data.resources, { ...row, kind: 'resource' }] }
				: {
						...data,
						preparation: {
							...data.preparation,
							sourceLinks: [...data.preparation.sourceLinks, row]
						}
					}
		);
	}
	function removeLink(id: string) {
		formData.update((data) =>
			student
				? {
						...data,
						resources: data.resources.filter((row) => row.id !== id),
						studentContent: {
							...data.studentContent,
							exercises: data.studentContent.exercises.map((item) =>
								item.resourceIds?.includes(id)
									? { ...item, resourceIds: item.resourceIds.filter((resourceId) => resourceId !== id) }
									: item
							),
							...(data.studentContent.dossiers && {
								dossiers: data.studentContent.dossiers.map((item) => ({
									...item,
									resourceIds: item.resourceIds.filter((resourceId) => resourceId !== id)
								}))
							}),
							...(data.studentContent.resourceGroups && {
								resourceGroups: data.studentContent.resourceGroups.map((group) => ({
									...group,
									resourceIds: group.resourceIds.filter((resourceId) => resourceId !== id)
								}))
							})
						}
					}
				: {
						...data,
						preparation: {
							...data.preparation,
							sourceLinks: data.preparation.sourceLinks.filter((row) => row.id !== id)
						}
					}
		);
		// Revalidate after structural edits so indexed errors follow the current rows.
		void form.validateForm({ update: true, focusOnError: false });
	}
</script>

<Form.Fieldset {form} name={prefix} class={['flex min-w-0 flex-col', rows.length ? 'gap-groups' : 'gap-content']}>
	<Form.Legend class={student ? 'mb-2 text-lg' : 'mb-2'}
		>{student ? 'Supports et liens' : 'Références privées'}</Form.Legend
	>
	<Form.Description>
		{student
			? 'Ajoutez les liens HTTPS des supports choisis. Pour remplacer un document, modifiez son lien puis enregistrez.'
			: 'Des liens HTTPS vers vos documents de préparation.'}
	</Form.Description>
	{#if rows.length === 0}
		<Empty.Root>
			<Empty.Header>
				<Empty.Title>{student ? 'Aucun support lié' : 'Aucune référence privée'}</Empty.Title>
				<Empty.Description
					>{student
						? 'Ajoutez les supports choisis pour ce module.'
						: 'Ajoutez un lien vers vos documents de préparation si nécessaire.'}</Empty.Description
				>
			</Empty.Header>
		</Empty.Root>
	{/if}
	{#each rows as row, index (row.id)}
		<section class="reference-row flex min-w-0 flex-col gap-4" aria-labelledby={`${row.id}-heading`}>
			<div class="flex items-center justify-between gap-3">
				<h3 id={`${row.id}-heading`} class="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
					{row.label || (student ? 'Nouveau support' : 'Nouvelle référence')}
				</h3>
				<Button
					type="button"
					size="icon"
					variant="destructive-outline"
					class="size-11 shrink-0"
					aria-label={`Retirer ${row.label || 'ce lien'}`}
					onclick={() => removeLink(row.id)}><TrashIcon aria-hidden="true" /></Button
				>
			</div>
			<div class="reference-fields">
				<EditorFields
					{form}
					name={`${prefix}[${index}].label`}
					id={`${row.id}-label`}
					label="Intitulé"
					required
					maxlength={200}
					element
				/>
				<EditorFields
					{form}
					name={`${prefix}[${index}].url`}
					id={`${row.id}-url`}
					label="Lien HTTPS"
					type="url"
					required
					description="Collez le lien de partage du document choisi."
					element
				/>
				{#if student}<EditorFields
						{form}
						name={`resources[${index}].kind`}
						id={`${row.id}-kind`}
						label="Type de lien"
						required
						options={kinds}
						element
					/>{/if}
			</div>
		</section>
		<Separator />
	{/each}
	<Form.FieldErrors class="empty:hidden" />
	<div class="flex flex-wrap items-center gap-3">
		<Button type="button" variant="outline" class="min-h-11" disabled={rows.length >= limit} onclick={addLink}
			><PlusIcon data-icon="inline-start" aria-hidden="true" />{student
				? 'Ajouter un support'
				: 'Ajouter une référence'}</Button
		>
		{#if rows.length >= limit}<p class="text-sm text-muted-foreground">
				Limite de {limit} liens atteinte.
			</p>{/if}
	</div>
</Form.Fieldset>

<style>
	.reference-fields {
		display: grid;
		min-width: 0;
		gap: 1rem;
	}
	.reference-row {
		padding-block: 0.25rem;
	}
	@media (min-width: 64rem) {
		.reference-fields {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
		}
		.reference-fields :global(> :last-child:nth-child(3)) {
			grid-column: 1 / -1;
			max-width: 22rem;
		}
	}
</style>
