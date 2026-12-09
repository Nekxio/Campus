<script lang="ts">
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { snapshot } from '$app/navigation';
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
	let query = $state('');
	let filter = $state<ModuleLibraryFilter>('all');
	let classId = $state('');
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
	};
</script>

<section class="module-library" aria-labelledby="modules">
	<header class="library-heading">
		<div>
			<div class="flex flex-wrap items-center gap-3">
				<h1 id="modules" class="page-title" tabindex="-1">Mes cours</h1>
			</div>
			<p>Retrouvez les contenus, les évaluations et l’accès étudiant de chaque cours.</p>
		</div>
		{#if modules.length}<Button href="/enseignant/modules/nouveau"
				><PlusIcon data-icon="inline-start" />Créer un cours</Button
			>{/if}
	</header>
	<div class="library-desk">
		<div class="catalog-results">
			{#if modules.length}
				<div class="compact-shelf">
					<Field.Field
						><Field.FieldLabel for="course-class">Classe</Field.FieldLabel><NativeSelect.Root
							id="course-class"
							bind:value={classId}
							><option value="">Toutes les classes</option>{#each classChoices as item (item.id)}<option value={item.id}
									>{classLabel(item)}</option
								>{/each}</NativeSelect.Root
						></Field.Field
					>
				</div>
				<Field.FieldGroup class="library-tools control-toolbar">
					<Field.Field
						><Field.FieldLabel for="module-search">Rechercher un cours</Field.FieldLabel><Input
							id="module-search"
							type="search"
							placeholder="Nom ou classe…"
							bind:value={query}
						/></Field.Field
					>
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

				<p class="library-count tabular-nums" role="status">
					{visible.length} cours affiché{visible.length > 1 ? 's' : ''} sur {modules.length}
				</p>
			{/if}
			{#if visible.length}
				<ul class="module-index">
					{#each visible as module (module.id)}
						<li class="module-entry">
							<Card.Root class="course-card" size="sm"
								><TeachingObject kind={module.paused ? 'reference' : 'course'} />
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
							</Card.Root>
						</li>
					{/each}
				</ul>
			{:else}
				<Empty.Root variant="surface" class="mt-6"
					><Empty.Header
						><Empty.Media variant="icon"><BookIcon aria-hidden="true" /></Empty.Media><Empty.Title
							>{modules.length ? 'Aucun cours trouvé' : 'Aucun cours créé'}</Empty.Title
						><Empty.Description
							>{modules.length
								? 'Essayez un autre nom ou affichez tous les cours.'
								: 'Préparez vos objectifs, vos supports et vos exercices dans votre premier cours.'}</Empty.Description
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
	.library-heading p {
		margin-top: 0.55rem;
		max-width: 57ch;
		color: var(--muted-foreground);
		font-size: 0.92rem;
	}
	.library-desk {
		margin-top: clamp(1.6rem, 3vw, 2.4rem);
	}
	.catalog-results {
		min-width: 0;
	}
	.catalog-results :global(.library-tools) {
		display: grid;
		grid-template-columns: minmax(0, 1.8fr) minmax(9rem, 1fr);
		gap: 0.65rem 1rem;
		align-items: end;
		max-width: 44rem;
	}
	.class-shelf {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.9rem;
		border-bottom: 1px solid var(--border);
		margin-block: 1.15rem 0.8rem;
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
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.8rem;
	}
	.module-entry {
		min-width: 0;
	}
	.module-entry :global(.course-card) {
		height: 100%;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-content: start;
		align-items: center;
		gap: 0.35rem 1rem;
		padding: 1rem 1.15rem 0.55rem;
		border: 1px solid var(--border);
		box-shadow: none;
		background: var(--card);
	}
	.module-entry :global(.course-card:focus-within),
	.module-entry :global(.course-card:hover) {
		border-color: var(--control-border);
	}
	.module-identity {
		min-width: 0;
	}
	.module-name {
		font: 620 clamp(1.02rem, 1.45cqw, 1.24rem)/1.22 var(--font-display);
		letter-spacing: -0.026em;
		overflow-wrap: anywhere;
	}
	.module-name a {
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
		font-size: 0.74rem;
		line-height: 1.35;
		color: var(--muted-foreground);
		margin-top: 0.45rem;
	}
	.module-actions {
		grid-column: 2;
		align-self: end;
		margin-top: 0.2rem;
		gap: 0.1rem;
	}
	.module-actions :global(a) {
		font-size: 0.77rem;
		min-height: 44px;
		padding-inline: 0.5rem;
	}
	.module-actions :global(a:first-child) {
		margin-inline-start: -0.5rem;
		color: var(--primary);
	}
	.module-actions :global(svg) {
		width: 0.85rem;
	}
	.compact-shelf {
		display: none;
	}
	@container library (max-width:53rem) {
		.module-index {
			grid-template-columns: 1fr;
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
			margin: 1rem 0 0.55rem;
		}
		.catalog-results :global(.library-tools) {
			grid-template-columns: minmax(0, 1fr) minmax(6.5rem, 0.7fr);
		}
		.module-entry :global(.course-card) {
			gap: 0.25rem 0.55rem;
			padding: 0.8rem;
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
			margin-inline-start: 0;
		}
	}
	@container library (max-width:24rem) {
		.catalog-results :global(.library-tools) {
			grid-template-columns: 1fr;
		}
	}
</style>
