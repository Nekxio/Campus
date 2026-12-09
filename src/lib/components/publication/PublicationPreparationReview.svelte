<script lang="ts">
	import { resolve } from '$app/paths';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { complementaryResources, type PublicationSelection } from '#lib/domain/publication.js';

	let {
		moduleId,
		selection: selected,
		returnSection,
		busy,
		hydrated
	}: {
		moduleId: string;
		selection: PublicationSelection;
		returnSection: string | null;
		busy: boolean;
		hydrated: boolean;
	} = $props();

	const preview = $derived(selected.draft ?? selected.published);
	const preparation = $derived.by(() => {
		if (!preview) return [];
		const resource = (kind: string) => preview.resources.some((item) => item.kind === kind);
		return [
			{
				id: 'supports',
				label: 'Supports du cours',
				present: resource('course') || preview.studentContent.exercises.length > 0,
				section: 'resources',
				subject: 'les supports du cours'
			},
			{
				id: 'consignes',
				label: 'Consignes',
				present:
					!!(preview.studentContent.instructions.trim() || preview.studentContent.projectInstructions.trim()) ||
					resource('instructions'),
				section: 'resources',
				subject: 'les consignes'
			},
			{
				id: 'bareme',
				label: 'Barème',
				present:
					preview.rubric.some((assessment) => assessment.groups.some((group) => group.lines.length > 0)) ||
					resource('rubric'),
				section: 'rubric',
				subject: 'le barème'
			},
			{
				id: 'echeances',
				label: 'Échéances et remise',
				present: preview.deadlines.length > 0,
				section: 'deadlines',
				subject: 'les échéances'
			},
			{
				id: 'seances',
				label: 'Séances',
				present:
					!!(preview.recap.trim() || preview.toDo.trim()) ||
					preview.lessonNotes.some((note) => note.recap.trim() || note.toDo.trim()),
				section: 'planning',
				subject: 'les séances'
			},
			{
				id: 'ressources',
				label: 'Ressources complémentaires',
				present: complementaryResources(preview).length > 0,
				section: 'resources',
				subject: 'les ressources complémentaires'
			}
		] as const;
	});
	const present = $derived(preparation.filter((item) => item.present));
	const missing = $derived(preparation.filter((item) => !item.present));
	const summary = $derived(`${present.length} / ${preparation.length} contenus présents`);
	const description =
		'Contenus visibles par les étudiants dans cet aperçu. Les éléments absents n’empêchent pas la publication.';
	const preparationQuery = (section: 'resources' | 'planning' | 'rubric' | 'deadlines') => {
		const rubric = section === 'rubric' || section === 'deadlines';
		const query = new URLSearchParams({
			contexte: selected.context.id,
			annee: selected.context.academicYear,
			...(selected.context.classId ? { classe: selected.context.classId } : {}),
			section: rubric ? (returnSection ?? 'resources') : section,
			...(rubric ? { retour: 'module' } : {})
		});
		return `${query}${section === 'deadlines' ? '#echeances-' + selected.context.id : ''}`;
	};
</script>

{#snippet preparationList(items: (typeof preparation)[number][])}
	<ul class="grid min-w-0 divide-y border-y">
		{#each items as item (item.id)}
			{@const missingResources = !item.present && item.id === 'ressources'}
			{@const action = item.present ? 'Modifier' : missingResources ? 'Ajouter' : 'Compléter'}
			{@const subject = missingResources ? 'des ressources complémentaires' : item.subject}
			<li class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2">
				<span class="min-w-0 text-sm font-medium">{item.label}</span>
				{#if !item.present}<Badge variant="secondary">{missingResources ? 'Aucune' : 'Absent'}</Badge>{/if}
				{#if !selected.context.archived}
					<a
						href={busy
							? undefined
							: resolve(
									`${item.section === 'rubric' || item.section === 'deadlines' ? '/enseignant/modules/[moduleId]/bareme' : '/enseignant/modules/[moduleId]'}?${preparationQuery(item.section)}`,
									{ moduleId }
								)}
						aria-disabled={busy || undefined}
						role={busy ? 'link' : undefined}
						tabindex={busy ? -1 : undefined}
						class="ml-auto inline-flex min-h-11 items-center rounded-control text-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-disabled:pointer-events-none aria-disabled:opacity-50"
						aria-label={`${action} ${subject}`}>{action}</a
					>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet checklist()}
	{#if missing.length}
		<section class="grid gap-2" aria-labelledby="preparation-missing-title">
			<h3 id="preparation-missing-title" class="item-title">Contenus absents de l’aperçu</h3>
			{@render preparationList(missing)}
		</section>
	{/if}
	{#if present.length}
		<section class="grid gap-2" aria-labelledby="preparation-present-title">
			<h3 id="preparation-present-title" class="item-title">Contenus présents ({present.length})</h3>
			{@render preparationList(present)}
		</section>
	{/if}
{/snippet}

{#snippet actionLabel()}
	<span class="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-start">
		<span class="font-semibold">Vérifier la préparation</span>
		<span class="text-xs font-normal text-muted-foreground tabular-nums">{summary}</span>
	</span>
{/snippet}

{#if preview}
	<div class="min-w-0 border-y py-2">
		{#if hydrated}
			<Sheet.Root>
				<Sheet.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="ghost" class="w-full justify-between px-2">
							{@render actionLabel()}
							<ChevronRightIcon data-icon="inline-end" aria-hidden="true" />
						</Button>
					{/snippet}
				</Sheet.Trigger>
				<Sheet.Content
					class="min-h-0 gap-0 overflow-hidden data-[side=right]:h-dvh data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
				>
					<Sheet.Header class="shrink-0 border-b pr-16">
						<Sheet.Title>Vérifier la préparation</Sheet.Title>
						<Sheet.Description>{description}</Sheet.Description>
					</Sheet.Header>
					<!-- svelte-ignore a11y_no_noninteractive_tabindex (Archived checklists need keyboard scrolling without links.) -->
					<div
						class="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-4 focus-visible:-outline-offset-2 sm:px-6"
						role="region"
						aria-label="Contenus de l’aperçu"
						tabindex="0"
					>
						{@render checklist()}
					</div>
				</Sheet.Content>
			</Sheet.Root>
		{:else}
			<details class="group">
				<summary class="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-2">
					{@render actionLabel()}
					<ChevronDownIcon class="size-4 shrink-0 group-open:rotate-180" aria-hidden="true" />
				</summary>
				<div class="grid gap-5 px-2 py-4">
					<p class="text-sm text-muted-foreground">{description}</p>
					{@render checklist()}
				</div>
			</details>
		{/if}
	</div>
{/if}
