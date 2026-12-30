<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import { formatCourseDeadline } from '#lib/components/publication/course-presentation.js';
	import { invalidateAll, snapshot } from '$app/navigation';
	import { localSearch } from '#lib/teaching/workspace-search.js';
	import { formatTeachingDate } from '#lib/teaching/calendar.js';
	import { onMount } from 'svelte';
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import { resolve } from '$app/paths';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import PublicHeader from '#lib/components/publication/PublicHeader.svelte';
	import LegalFooter from '#lib/components/legal/LegalFooter.svelte';
	import QuizEmailSignupDialog from '#lib/components/quizzes/QuizEmailSignupDialog.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	let query = $state('');
	let showAllDates = $state(false);
	let refreshing = $state(false);
	let refreshMessage = $state('');
	const refresh = async () => {
		refreshing = true;
		refreshMessage = '';
		try {
			await invalidateAll();
			refreshMessage = data.activities.length ? 'Liste actualisée.' : 'Aucun quiz ouvert pour le moment.';
		} catch {
			refreshMessage = 'Actualisation impossible. Vérifiez votre connexion et réessayez.';
		} finally {
			refreshing = false;
		}
	};
	let mounted = $state(false);
	let searchInput = $state<HTMLInputElement | null>(null);
	onMount(() => {
		mounted = true;
	});
	snapshot({
		capture: () => query,
		restore: (value) => (query = value)
	});
	const matches = $derived(localSearch(query));
	const visibleModules = $derived(data.modules.filter((module) => matches(module.title)));
	const resetSearch = () => {
		query = '';
		searchInput?.focus();
	};
</script>

<PageHead
	title={data.className}
	description="Retrouver les supports, les consignes et les échéances des cours publiés de la classe."
	image="directory"
	publicContent
/>
<div class="public-reading-shell min-h-screen">
	<PublicHeader mainId="modules" />
	<main id="modules" tabindex="-1" class="class-directory">
		<header class="directory-introduction">
			<TeachingObject kind="class" size="large" />
			<div>
				<h1 class="page-title">{data.className}</h1>
				<div class="flex flex-wrap items-center gap-x-4">
					<p class="directory-year">Année {data.academicYear}</p>
					{#if data.modules.length}
						<Button variant="link" class="px-0" disabled={!mounted || refreshing} onclick={refresh}
							><RefreshCw aria-hidden="true" />{refreshing ? 'Actualisation…' : 'Actualiser'}</Button
						>
					{/if}
				</div>
				{#if refreshMessage}<p role="status" class="text-sm text-muted-foreground">{refreshMessage}</p>{/if}
			</div>
		</header>
		{#if data.activities.length}
			<section
				class="mt-4 rounded-(--radius-panel) bg-accent px-4 py-4 sm:px-6"
				aria-labelledby="open-activities"
				data-sveltekit-preload-data="off"
			>
				<h2 id="open-activities" class="section-title">Quiz ouverts</h2>
				<ul class="divide-y divide-border">
					{#each data.activities as activity (activity.runId)}
						<li class="flex flex-wrap items-center justify-between gap-3 pt-3 pb-3 last:pb-0">
							<div class="min-w-0 flex-1 basis-52">
								<h3 class="font-semibold">{activity.title}</h3>
								<p class="text-sm">{activity.course} · {activity.status === 'lobby' ? 'Salle ouverte' : 'En cours'}</p>
							</div>
							<Button
								class="max-sm:w-full"
								href={resolve('/modules/[contextId]/quiz/[runId]', {
									contextId: activity.contextId,
									runId: activity.runId
								})}
								aria-label={`Rejoindre ${activity.title} · ${activity.course}`}
								>Rejoindre<ArrowRightIcon aria-hidden="true" /></Button
							>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		{#if data.deadlines.length}
			<section class="directory-content" aria-labelledby="class-deadlines" data-sveltekit-preload-data="off">
				<h2 id="class-deadlines" class="section-title">Prochaines échéances</h2>
				<ul class="divide-y border-y" id="class-dates">
					{#each showAllDates ? data.deadlines : data.deadlines.slice(0, 5) as deadline, index (deadline.contextId + '-' + index)}
						<li>
							<a
								class="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-3 hover:text-primary"
								href={resolve(
									`/modules/[contextId]?tab=dossiers${deadline.dossier ? '&dossier=' + deadline.dossier + '&section=remise' : '#echeances'}`,
									{ contextId: deadline.contextId }
								)}
							>
								<span class="min-w-0 flex-1 basis-64"
									><strong class="block">{deadline.label}</strong><span class="text-sm text-muted-foreground"
										>{deadline.course}</span
									></span
								>
								<time class="text-sm font-medium tabular-nums" datetime={deadline.dueAt}
									>{formatCourseDeadline(deadline.dueAt)}</time
								>
								<ArrowRightIcon aria-hidden="true" class="size-4 text-primary" />
							</a>
						</li>
					{/each}
				</ul>
				{#if data.deadlines.length > 5}
					<Button
						variant="link"
						class="px-0"
						aria-controls="class-dates"
						aria-expanded={showAllDates}
						onclick={() => (showAllDates = !showAllDates)}
					>
						{showAllDates ? 'Voir les cinq prochaines échéances' : `Afficher les ${data.deadlines.length} échéances`}
					</Button>
				{/if}
			</section>
		{/if}
		<section aria-labelledby="published-modules" class="directory-content">
			<div class="directory-section-heading">
				<div class="directory-heading-copy">
					<h2 id="published-modules" class="section-title">Cours</h2>
					<p class="directory-total tabular-nums">
						{#if query.trim()}{visibleModules.length} sur {data.modules.length}{:else}{data.modules.length} publié{data
								.modules.length > 1
								? 's'
								: ''}{/if}
					</p>
				</div>
				{#if data.modules.length}<Field.FieldGroup class="directory-search"
						><Field.Field
							><Field.FieldLabel for="course-search">Rechercher un cours</Field.FieldLabel>
							<div class="directory-query">
								<Input
									id="course-search"
									disabled={!mounted}
									type="search"
									placeholder="Nom du cours…"
									aria-describedby="course-search-results"
									bind:ref={searchInput}
									bind:value={query}
								/>
								{#if query.trim() && visibleModules.length}
									<Button
										type="button"
										variant="ghost"
										size="icon"
										aria-label="Effacer la recherche"
										onclick={resetSearch}><XIcon aria-hidden="true" /></Button
									>
								{/if}
							</div>
							<p
								id="course-search-results"
								role="status"
								aria-label="Résultats de la recherche"
								class="sr-only whitespace-normal"
							>
								{visibleModules.length} cours affiché{visibleModules.length > 1 ? 's' : ''} sur {data.modules.length}
							</p></Field.Field
						></Field.FieldGroup
					>{/if}
			</div>
			<div>
				{#if data.modules.length > 0}
					{#if visibleModules.length === 0}<Empty.Root
							><Empty.Header><Empty.Title role="heading" aria-level={3}>Aucun cours trouvé</Empty.Title></Empty.Header
							><Empty.Content
								><Button variant="outline" onclick={resetSearch}>Afficher tous les cours</Button></Empty.Content
							></Empty.Root
						>{/if}
					{#if visibleModules.length > 0}
						<div class="module-directory">
							{#each visibleModules as module (module.contextId)}
								<article class="directory-module">
									<a
										class="directory-card"
										href={resolve('/modules/[contextId]', { contextId: module.contextId })}
										aria-label={`Ouvrir le cours ${module.title}`}
										aria-describedby={`course-date-${module.contextId}`}
									>
										<div class="course-symbol" aria-hidden="true"><TeachingObject kind="course" size="small" /></div>
										<div class="module-copy">
											<h3 class="item-title"><span>{module.title}</span></h3>
											{#if module.description.trim()}
												<p class="module-description reading-text">{module.description}</p>
											{/if}
											<p id={`course-date-${module.contextId}`} class="module-publication metadata">
												Publié le <time datetime={module.publishedAt}>{formatTeachingDate(module.publishedAt)}</time>
											</p>
										</div>
										<ArrowRightIcon class="mt-1 size-5 text-primary" aria-hidden="true" />
									</a>
									{#if module.hasSupports || module.hasResources}
										<div class="-mt-2 flex flex-wrap gap-x-5 pb-2 sm:pl-14" data-sveltekit-preload-data="off">
											{#if module.hasSupports}<Button
													class="px-0"
													variant="link"
													aria-label={`Supports · ${module.title}`}
													href={resolve('/modules/[contextId]?tab=supports', { contextId: module.contextId })}
													>Supports</Button
												>{/if}
											{#if module.hasResources}<Button
													class="px-0"
													variant="link"
													aria-label={`Ressources · ${module.title}`}
													href={resolve('/modules/[contextId]?tab=ressources', { contextId: module.contextId })}
													>Ressources</Button
												>{/if}
										</div>
									{/if}
								</article>
							{/each}
						</div>
					{/if}{:else}<Empty.Root
						><Empty.Header><Empty.Title>Aucun cours publié pour le moment</Empty.Title></Empty.Header></Empty.Root
					>{/if}
			</div>
		</section>
	</main>
	<LegalFooter action={data.quizEmail ? quizEmailSignup : undefined} />
</div>

{#snippet quizEmailSignup()}
	{#if data.quizEmail}
		<QuizEmailSignupDialog {...data.quizEmail} />
	{/if}
{/snippet}

<style>
	.class-directory {
		width: min(100%, 84rem);
		margin-inline: auto;
		padding: clamp(1rem, 2vw, 1.75rem) max(clamp(1.15rem, 4vw, 4rem), env(safe-area-inset-left))
			max(4rem, env(safe-area-inset-bottom));
		overflow-wrap: anywhere;
	}
	.directory-introduction {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.75rem;
	}
	.directory-introduction :global(.teaching-object) {
		grid-area: 1 / 2;
		--object-size: 4.5rem;
	}
	.directory-introduction h1 {
		font: 500 clamp(2.15rem, 4vw, 3.8rem)/1.07 var(--font-editorial);
		letter-spacing: -0.035em;
	}
	.directory-year {
		font-size: 0.875rem;
		color: var(--muted-foreground);
		line-height: 1.5;
	}
	.directory-content {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.25rem;
		min-width: 0;
		padding-top: clamp(1.05rem, 2.5vw, 1.8rem);
	}
	.directory-section-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 0.65rem 1.5rem;
	}
	.directory-heading-copy {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.35rem 0.7rem;
	}
	.directory-section-heading h2 {
		font-size: 1.4rem;
		font-weight: 650;
	}
	.directory-total {
		color: var(--muted-foreground);
		font-size: 0.86rem;
	}
	.directory-section-heading :global(.directory-search) {
		flex: 0 1 22rem;
	}
	.directory-query {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.25rem;
	}
	.directory-query :global(input::-webkit-search-cancel-button) {
		appearance: none;
	}
	.module-directory,
	.directory-module,
	.module-copy {
		min-width: 0;
	}
	.directory-card {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: start;
		gap: 0.4rem clamp(0.55rem, 2vw, 1rem);
		padding-block: 1.25rem;
		color: inherit;
	}
	.directory-module + .directory-module {
		border-top: 1px solid var(--border);
	}
	.directory-card:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: 3px;
	}
	.directory-card:active {
		color: var(--primary);
	}
	@media (hover: hover) {
		.directory-card:hover {
			background: var(--muted);
		}
		.directory-card:hover h3 {
			text-decoration: underline;
			text-underline-offset: 0.15em;
		}
	}
	.directory-module h3 {
		font: 630 clamp(1.25rem, 1.8vw, 1.65rem)/1.14 var(--font-display, var(--font-ui));
		letter-spacing: -0.02em;
	}
	.module-description {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		max-width: 65ch;
		white-space: pre-line;
		line-height: 1.6;
		margin-top: 0.55rem;
	}
	.module-publication {
		margin-top: 0.55rem;
		color: var(--muted-foreground);
		font-size: 0.8rem;
	}
	@media (min-width: 58rem) {
		.class-directory {
			width: min(100%, 70rem);
			padding-top: 3rem;
		}
		.directory-introduction {
			grid-template-columns: auto minmax(0, 1fr);
			gap: 1.25rem;
		}
		.directory-introduction :global(.teaching-object) {
			grid-area: auto;
			--object-size: 6rem;
		}
	}
	.module-directory {
		display: grid;
		border-top: 1px solid var(--border);
		align-content: start;
	}
	.course-symbol {
		display: grid;
		width: 2.6rem;
		height: 2.6rem;
		place-items: center;
		align-self: start;
		border-radius: var(--radius-control);
		background: transparent;
	}
	.course-symbol :global(.teaching-object) {
		width: 100%;
		height: auto;
	}
	@media (max-width: 39.99rem) {
		.directory-section-heading :global(.directory-search) {
			flex-basis: 100%;
		}
		.course-symbol {
			width: 2.25rem;
			height: 2.25rem;
		}
	}
</style>
