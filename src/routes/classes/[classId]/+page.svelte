<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import { formatTeachingDate } from '#lib/teaching/calendar.js';
	import { onMount } from 'svelte';
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import PublicHeader from '#lib/components/publication/PublicHeader.svelte';
	import LegalFooter from '#lib/components/legal/LegalFooter.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import type { PublicClassData } from '#lib/domain/publication.js';
	let { data }: { data: PublicClassData } = $props();
	let query = $state('');
	let mounted = $state(false);
	let searchInput = $state<HTMLInputElement | null>(null);
	onMount(() => {
		mounted = true;
	});
	const visibleModules = $derived(
		data.modules.filter((module) => module.title.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')))
	);
	const resetSearch = () => {
		query = '';
		searchInput?.focus();
	};
</script>

<PageHead
	title={data.className}
	description="Retrouver les supports, les consignes et les échéances des modules publiés de la classe."
	publicContent
/>
<div class="public-reading-shell min-h-screen">
	<PublicHeader mainId="modules" />
	<main id="modules" tabindex="-1" class="class-directory">
		<header class="directory-introduction">
			<div>
				<h1 class="page-title">{data.className}</h1>
				<p class="directory-year">Année {data.academicYear}</p>
			</div>
			<p class="directory-description reading-text">
				Retrouvez les supports, les consignes et les échéances de vos modules.
			</p>
		</header>
		<section aria-labelledby="published-modules" class="directory-content">
			<div class="directory-section-heading">
				<div class="directory-heading-copy">
					<h2 id="published-modules" class="section-title">Modules</h2>
					<p class="directory-total">{data.modules.length} publié{data.modules.length > 1 ? 's' : ''}</p>
				</div>
				{#if data.modules.length}<Field.FieldGroup class="directory-search"
						><Field.Field
							><Field.FieldLabel for="course-search">Rechercher un cours</Field.FieldLabel><Input
								id="course-search"
								disabled={!mounted}
								type="search"
								placeholder="Nom du module…"
								aria-describedby="course-search-results"
								bind:ref={searchInput}
								bind:value={query}
							/>
							<p id="course-search-results" role="status" aria-label="Résultats de la recherche" class="sr-only">
								{visibleModules.length} cours affiché{visibleModules.length > 1 ? 's' : ''} sur {data.modules.length}
							</p></Field.Field
						></Field.FieldGroup
					>{/if}
			</div>
			<div>
				{#if data.modules.length > 0}
					{#if visibleModules.length === 0}<Empty.Root
							><Empty.Header
								><Empty.Title role="heading" aria-level={3}>Aucun cours trouvé</Empty.Title><Empty.Description
									>Essayez un autre nom de module.</Empty.Description
								></Empty.Header
							><Empty.Content
								><Button variant="outline" onclick={resetSearch}>Afficher tous les cours</Button></Empty.Content
							></Empty.Root
						>{/if}
					{#if visibleModules.length > 0}<div class="module-directory">
							{#each visibleModules as module (module.contextId)}<article class="directory-module">
									<div class="course-symbol" aria-hidden="true"><TeachingObject kind="course" size="small" /></div>
									<div class="module-copy">
										<h3 class="item-title"><span>{module.title}</span></h3>
										{#if module.description.trim()}<p class="module-description reading-text">
												{module.description}
											</p>{/if}
										<p class="module-publication metadata">
											Publié le <time datetime={module.publishedAt}>{formatTeachingDate(module.publishedAt)}</time>
										</p>
									</div>
									<Button
										variant="link"
										class="directory-open"
										href={module.publicPath}
										aria-label={`Ouvrir le cours ${module.title}`}
										>Ouvrir le cours<ArrowRightIcon data-icon="inline-end" aria-hidden="true" /></Button
									>
								</article>{/each}
						</div>{/if}{:else}<Empty.Root
						><Empty.Header
							><Empty.Title>Aucun module publié pour le moment</Empty.Title><Empty.Description
								>Les modules apparaîtront ici lorsque leur contenu sera publié.</Empty.Description
							></Empty.Header
						></Empty.Root
					>{/if}
			</div>
		</section>
	</main>
	<LegalFooter />
</div>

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
		grid-template-columns: minmax(0, 1.9fr) minmax(13rem, 0.8fr);
		align-items: center;
		gap: 2rem;
		padding-bottom: clamp(1rem, 2.4vw, 1.75rem);
		border-bottom: 1px solid var(--border);
	}
	.directory-introduction h1 {
		font: 565 clamp(2.1rem, 4.5vw, 4.15rem)/1.04 var(--font-display, var(--font-ui));
		letter-spacing: -0.03em;
	}
	.directory-year {
		font-size: 0.875rem;
		color: var(--muted-foreground);
		margin-top: 0.65rem;
	}
	.directory-description {
		max-width: 37ch;
		line-height: 1.55;
		color: var(--muted-foreground);
	}
	.directory-content {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.25rem;
		max-width: 58rem;
		margin-inline: auto;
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
		font-size: 1.1rem;
		font-weight: 650;
	}
	.directory-total {
		color: var(--muted-foreground);
		font-size: 0.86rem;
	}
	.directory-section-heading :global(.directory-search) {
		flex: 0 1 22rem;
	}
	.module-directory,
	.directory-module,
	.module-copy {
		min-width: 0;
	}
	.directory-module {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 1rem;
		align-items: start;
		padding: 1.25rem 0;
		border-bottom: 1px solid var(--border);
	}
	.directory-module:first-child {
		padding-top: 0;
	}
	.directory-module h3 {
		font: 575 clamp(1.25rem, 1.8vw, 1.65rem)/1.14 var(--font-display, var(--font-ui));
		letter-spacing: -0.02em;
	}
	.module-description {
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
	.class-directory :global(.directory-open) {
		color: var(--primary);
		align-self: start;
		white-space: normal;
		height: auto;
		text-align: left;
	}
	@media (max-width: 50rem) {
		.directory-introduction {
			grid-template-columns: 1fr;
			gap: 0.55rem;
		}
		.directory-description {
			max-width: 65ch;
		}
	}
	@media (max-width: 32rem) {
		.directory-module {
			grid-template-columns: 1fr;
			gap: 0.25rem;
		}
		.class-directory :global(.directory-open) {
			justify-self: start;
			padding-inline-start: 0;
		}
	}

	.module-directory {
		display: grid;
		gap: 0.65rem;
		align-content: start;
	}
	.directory-module,
	.directory-module:first-child {
		padding: clamp(0.85rem, 2vw, 1.3rem);
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius-container);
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
		.directory-module,
		.directory-module:first-child {
			grid-template-columns: 2.25rem minmax(0, 1fr);
			gap: 0.4rem 0.8rem;
		}
		.course-symbol {
			width: 2.25rem;
			height: 2.25rem;
		}
		.directory-module :global(.directory-open) {
			grid-column: 2;
			padding-inline: 0;
			justify-self: start;
		}
	}
</style>
