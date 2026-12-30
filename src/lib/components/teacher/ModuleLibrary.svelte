<script lang="ts">
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import { beforeNavigate, snapshot } from '$app/navigation';
	import { untrack } from 'svelte';
	import { useWorkspaceNavigation } from '#lib/components/teaching/workspace-navigation.svelte.js';
	import { resolve } from '$app/paths';
	import ListChecksIcon from '@lucide/svelte/icons/list-checks';
	import NotebookPenIcon from '@lucide/svelte/icons/notebook-pen';
	import BookIcon from '@lucide/svelte/icons/book-open';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { filterModules, type ModuleLibraryFilter } from '#lib/teaching/module-library.js';
	import type { ModuleSummary } from '#lib/teaching/types.js';
	import { currentAcademicYear } from '#lib/domain/academic-year.js';

	let { modules }: { modules: ModuleSummary[] } = $props();
	const navigation = useWorkspaceNavigation();
	const previous = untrack(() => navigation.libraryReturn);
	let query = $state(previous?.query ?? '');
	let filter = $state<ModuleLibraryFilter>(previous?.filter ?? 'all');
	let classId = $state(previous?.classId ?? '');
	beforeNavigate(({ to }) => {
		if (to?.route.id === '/enseignant/modules/nouveau') navigation.libraryReturn = { query, filter, classId };
	});
	const classChoices = $derived(
		[...new Map(modules.flatMap((module) => module.classes).map((item) => [item.id, item])).values()].sort(
			(a, b) => a.name.localeCompare(b.name, 'fr') || b.academicYear.localeCompare(a.academicYear)
		)
	);
	const classLabel = (item: ModuleSummary['classes'][number]) =>
		classChoices.some((other) => other.id !== item.id && other.name === item.name)
			? item.name + ' · ' + item.academicYear
			: item.name;
	const visible = $derived(
		filterModules(modules, query, filter).filter(
			(module) => !classId || module.classes.some((item) => item.id === classId)
		)
	);
	snapshot({
		capture: () => ({ query, filter, classId }),
		restore: (value) => {
			query = value.query;
			filter = value.filter;
			classId = value.classId ?? '';
		}
	});
	const clear = () => {
		query = '';
		filter = 'all';
		classId = '';
		document.getElementById('module-search')?.focus();
	};
</script>

<section class="module-library" aria-labelledby="modules">
	<header class="library-heading">
		<h1 id="modules" class="page-title" tabindex="-1">Mes cours</h1>
		{#if modules.length}<Button href="/enseignant/modules/nouveau"
				><PlusIcon data-icon="inline-start" />Créer un cours</Button
			>{/if}
	</header>
	<div class="library-desk">
		<div class="catalog-results">
			{#if modules.length}
				<Field.FieldGroup class="library-tools control-toolbar">
					<Field.Field
						><Field.FieldLabel for="module-search">Rechercher un cours</Field.FieldLabel><Input
							id="module-search"
							type="search"
							placeholder="Nom ou classe…"
							bind:value={query}
						/></Field.Field
					>
					<div class="compact-shelf">
						<Field.Field
							><Field.FieldLabel for="course-class">Classe</Field.FieldLabel><NativeSelect.Root
								id="course-class"
								bind:value={classId}
								><option value="">Toutes</option>{#each classChoices as item (item.id)}<option value={item.id}
										>{classLabel(item)}</option
									>{/each}</NativeSelect.Root
							></Field.Field
						>
					</div>
					<Field.Field
						><Field.FieldLabel for="module-filter">Afficher</Field.FieldLabel><NativeSelect.Root
							id="module-filter"
							bind:value={filter}
						>
							<option value="all">Tous les cours</option><option value="review">À relire</option><option
								value="unassigned">Sans classe</option
							><option value="paused">Mis de côté</option>
						</NativeSelect.Root></Field.Field
					>
				</Field.FieldGroup>
				{#if modules.length}
					<nav class="class-shelf" aria-label="Filtrer par classe">
						<button type="button" aria-pressed={!classId} onclick={() => (classId = '')}>Toutes les classes</button
						>{#each classChoices as item (item.id)}<button
								type="button"
								aria-pressed={classId === item.id}
								onclick={() => (classId = item.id)}>{classLabel(item)}</button
							>{/each}
					</nav>
				{/if}

				<div class="flex flex-wrap items-center justify-between gap-x-3">
					<p class="library-count tabular-nums" role="status">
						{visible.length} cours affiché{visible.length > 1 ? 's' : ''} sur {modules.length}
					</p>
					{#if visible.length && (query || classId || filter !== 'all')}
						<Button variant="ghost" class="min-h-11" onclick={clear}>
							<span>Réinitialiser <span class="max-sm:sr-only">les filtres</span></span>
						</Button>
					{/if}
				</div>
			{/if}
			{#if visible.length}
				<ul class="module-index">
					{#each visible as module (module.id)}
						<li class="module-entry">
							<div class="course-card">
								<TeachingObject kind={module.paused ? 'reference' : 'course'} />
								<div class="module-identity">
									<h2 class="module-name">
										<a href={resolve('/enseignant/modules/[moduleId]/atelier', { moduleId: module.id })}
											>{module.title}</a
										>
									</h2>
									{#if module.description}<p class="module-description">{module.description}</p>{/if}
									<div class="module-meta">
										{#if module.needsReview}<Badge variant="outline">À relire</Badge>{/if}
										{#if module.paused}<Badge variant="secondary">Mis de côté · privé</Badge>{/if}
										{#each module.classes as item (item.id)}<span
												>{item.name}{#if item.academicYear !== currentAcademicYear()}
													· {item.academicYear}{/if}</span
											>{:else}<span>Sans classe associée</span>{/each}
										<span
											>{module.resourceCount} ressource{module.resourceCount > 1 ? 's' : ''} préparée{module.resourceCount >
											1
												? 's'
												: ''}</span
										>
									</div>
								</div>
								<nav class="module-actions" aria-label={`Travailler sur ${module.title}`}>
									<Button variant="ghost" href={`/enseignant/modules/${module.id}?section=preparation`}
										><NotebookPenIcon data-icon="inline-start" />Préparer</Button
									>
									<Button variant="ghost" href={`/enseignant/modules/${module.id}/bareme?retour=module`}
										><ListChecksIcon data-icon="inline-start" />Barème</Button
									>
									<Button variant="ghost" href={`/enseignant/modules/${module.id}/publication`}
										><GlobeIcon data-icon="inline-start" />Partage</Button
									>
								</nav>
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				<Empty.Root variant="surface" class="mt-6"
					><Empty.Header
						><Empty.Media variant="icon"><BookIcon aria-hidden="true" /></Empty.Media><Empty.Title
							>{modules.length ? 'Aucun cours trouvé' : 'Aucun cours créé'}</Empty.Title
						></Empty.Header
					><Empty.Content
						>{#if modules.length}<Button variant="outline" onclick={clear}>Réinitialiser la recherche</Button
							>{:else}<Button href="/enseignant/modules/nouveau">Créer un cours</Button>{/if}</Empty.Content
					></Empty.Root
				>
			{/if}
		</div>
	</div>
</section>

<style>
	.module-library {
		container: library / inline-size;
	}
	.library-heading {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
	}
	.library-desk {
		margin-top: 1.25rem;
	}
	.catalog-results {
		min-width: 0;
	}
	.catalog-results :global(.library-tools) {
		display: grid;
		grid-template-columns: minmax(0, 1.8fr) minmax(9rem, 1fr);
		gap: 0.65rem 1rem;
		align-items: end;
		max-width: 54rem;
	}
	.class-shelf {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.9rem;
		margin-block: 0.6rem 0;
	}
	.class-shelf button {
		min-height: 44px;
		padding: 0.4rem 0.1rem;
		border-bottom: 2px solid transparent;
		line-height: 1.25;
		font-size: 0.86rem;
		color: var(--muted-foreground);
		overflow-wrap: anywhere;
	}
	.class-shelf button[aria-pressed='true'] {
		color: var(--foreground);
		font-weight: 620;
		border-bottom-color: var(--primary);
	}
	.class-shelf button:hover {
		color: var(--primary);
	}
	.library-count {
		margin: 0.65rem 0 0.75rem;
		font-size: 0.8rem;
		color: var(--muted-foreground);
		font-variant-numeric: tabular-nums;
	}
	.module-index {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	.module-entry {
		min-width: 0;
	}
	.module-entry + .module-entry {
		border-top: 1px solid var(--border);
	}
	.course-card {
		height: 100%;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) minmax(18rem, auto);
		align-content: center;
		align-items: center;
		gap: 0.35rem 1rem;
		padding-block: 0.875rem;
	}
	.course-card :global(.teaching-object) {
		width: 3.5rem;
	}
	.module-meta span {
		overflow-wrap: anywhere;
	}
	.module-identity {
		min-width: 0;
	}
	.module-name {
		font: 640 1.25rem/1.2 var(--font-display);
		letter-spacing: -0.026em;
		overflow-wrap: anywhere;
	}
	.module-name a {
		display: flex;
		align-items: center;
		min-height: 44px;
		max-width: 100%;
		color: var(--foreground);
		text-underline-offset: 0.18em;
	}
	.module-name a:hover {
		text-decoration: underline;
	}
	.module-description {
		color: var(--muted-foreground);
		font-size: 0.84rem;
		margin-top: 0.32rem;
		overflow-wrap: anywhere;
	}
	.module-meta,
	.module-actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.25rem 0.55rem;
	}
	.module-meta {
		font-size: 0.8125rem;
		line-height: 1.35;
		color: var(--muted-foreground);
		margin-top: 0.45rem;
	}
	.module-actions {
		justify-content: end;
		gap: 0.2rem;
	}
	.module-actions :global(a) {
		font-size: 0.85rem;
		min-height: 44px;
		padding-inline: 0.5rem;
	}
	.module-actions :global(a:first-child) {
		background: var(--accent);
		color: var(--accent-foreground);
	}
	.module-actions :global(a:first-child:hover) {
		background: var(--primary);
		color: var(--primary-foreground);
	}
	.compact-shelf {
		display: none;
	}
	@container library (max-width:53rem) {
		.course-card {
			grid-template-columns: auto minmax(0, 1fr);
		}
		.module-actions {
			grid-column: 2;
			justify-content: start;
			margin-top: 0.5rem;
		}
	}
	@container library (max-width:38rem) {
		.library-heading {
			flex-wrap: wrap;
		}
		.class-shelf {
			display: none;
		}
		.compact-shelf {
			display: block;
		}
		.catalog-results :global(.library-tools) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.catalog-results :global(.library-tools > :first-child) {
			grid-column: 1/-1;
		}
		.module-name {
			font-size: 1.125rem;
		}
		.course-card {
			gap: 0.25rem 0.55rem;
			padding: 1rem 0;
		}
		.module-entry :global(.teaching-object) {
			width: 3rem;
		}
		.module-actions {
			grid-column: 1/-1;
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
			align-items: stretch;
		}
		.module-actions :global(a:first-child) {
			font-weight: 600;
		}
	}
	@container library (max-width:27rem) {
		.module-actions :global(svg) {
			display: none;
		}
		.module-actions :global(a) {
			padding-inline: 0.25rem;
		}
	}
	@container library (width < 21rem) {
		.catalog-results :global(.library-tools) {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (forced-colors: active) {
		.course-card {
			grid-template-columns: minmax(0, 1fr);
		}
		.module-actions {
			grid-column: 1;
		}
	}
</style>
