<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import CopyLink from '#lib/components/shared/CopyLink.svelte';
	import { snapshot } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { localSearch } from '#lib/teaching/workspace-search.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	let query = $state('');
	let input = $state<HTMLInputElement | null>(null);
	snapshot({
		capture: () => query,
		restore: (value) => (query = value)
	});
	const searchable = $derived(data.publishedClasses.length > 1 || data.publishedClasses[0]?.moduleCount > 1);
	const matches = $derived(localSearch(query));
	const groups = $derived(
		!searchable || !query.trim()
			? data.publishedClasses
			: data.publishedClasses.flatMap((item) => {
					const courses = item.courses.filter((course) =>
						matches([item.className, item.academicYear, course.title].join(' '))
					);
					return courses.length ? [{ ...item, courses }] : [];
				})
	);
</script>

<PageHead title="Liens étudiants" description="Ouvrir ou copier les liens étudiants des classes et des cours." />
<div class="page-sections max-w-6xl min-w-0">
	<header class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="page-title">Liens étudiants</h1>
		</div>
		{#if data.publishedClasses.length}<Button variant="outline" href={resolve('/enseignant/modules')}
				>Ouvrir mes cours</Button
			>{/if}
	</header>
	{#if searchable}
		<label class="grid max-w-lg gap-2 text-sm font-medium">
			Rechercher un lien
			<Input type="search" bind:ref={input} bind:value={query} placeholder="Cours, classe ou année" />
		</label>
		<div class="flex flex-wrap items-center gap-3">
			<p role="status" class="text-sm text-muted-foreground tabular-nums">
				{groups.length
					? `${groups.reduce((total, item) => total + item.courses.length, 0)} cours`
					: 'Aucun lien trouvé.'}
			</p>
			{#if query}<Button
					variant="ghost"
					onclick={() => {
						query = '';
						input?.focus();
					}}>Afficher tous les liens</Button
				>{/if}
		</div>
	{/if}
	{#if groups.length}
		<ul class="links-directory" aria-label="Classes avec des pages publiées">
			{#each groups as item (item.publicPath)}
				<li>
					<div class="directory-heading">
						<div>
							<h2 class="section-title">{item.className}</h2>
							<p class="directory-year">{item.academicYear}</p>
						</div>
						<div class="directory-actions">
							<Button
								href={resolve('/classes/[classId]', { classId: item.publicId })}
								target="_blank"
								rel="noopener noreferrer"
								variant="outline"
								aria-label={'Ouvrir la classe ' + item.className + ', nouvel onglet'}
								>Ouvrir la classe<ExternalLinkIcon aria-hidden="true" data-icon="inline-end" /></Button
							>
							<CopyLink
								href={resolve('/classes/[classId]', { classId: item.publicId })}
								label="Copier le lien"
								accessibleLabel={'Copier le lien de la classe ' + item.className}
							/>
						</div>
					</div>
					<ul aria-label={'Cours de ' + item.className}>
						{#each item.courses as course (course.publicPath)}
							<li class="course-row">
								<a
									href={resolve(course.publicPath.slice(1) as `modules/${string}`)}
									target="_blank"
									rel="noopener noreferrer"
									class="course-link"
									>{course.title}<ExternalLinkIcon aria-hidden="true" /><span class="sr-only"
										>Ouvrir le cours, nouvel onglet</span
									></a
								>
								<CopyLink
									href={resolve(course.publicPath.slice(1) as `modules/${string}`)}
									label="Copier le lien"
									accessibleLabel={'Copier le lien du cours ' + course.title}
								/>
							</li>
						{/each}
					</ul>
				</li>
			{/each}
		</ul>
	{:else if !data.publishedClasses.length}
		<Empty.Root variant="surface">
			<Empty.Header>
				<Empty.Media variant="icon"><GlobeIcon aria-hidden="true" /></Empty.Media>
				<Empty.Title>Aucune page étudiante disponible</Empty.Title>
				<Empty.Description
					>Associez un cours à une classe, puis consultez son partage depuis l’atelier.</Empty.Description
				>
			</Empty.Header>
			<Empty.Content><Button href={resolve('/enseignant/modules')}>Ouvrir mes cours</Button></Empty.Content>
		</Empty.Root>
	{/if}
</div>

<style>
	.links-directory {
		container: directory / inline-size;
		display: grid;
		gap: 1rem;
	}
	.links-directory > li + li {
		border-top: 1px solid var(--workspace-divider);
	}
	.links-directory > li {
		padding-block-start: 0.5rem;
		display: grid;
		grid-template-columns: minmax(15rem, 1fr) minmax(0, 1.5fr);
		gap: clamp(0.75rem, 3vw, 3rem);
		align-items: start;
		min-width: 0;
	}
	.directory-year {
		font-variant-numeric: tabular-nums;
		color: var(--muted-foreground);
		font-size: 0.84rem;
		margin-top: 0.3rem;
	}
	.directory-heading .section-title {
		font: 630 1.5rem/1.14 var(--font-display, var(--font-ui));
		letter-spacing: -0.025em;
	}
	.directory-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.6rem;
		margin-top: 0.85rem;
	}
	.directory-actions :global(button),
	.directory-actions :global(a) {
		font-size: 0.82rem;
	}
	.course-row {
		display: flex;
		align-items: center;
		gap: 0.25rem 1rem;
		justify-content: space-between;
		padding: 0.55rem 0;
	}
	@container directory (width >= 48rem) {
		.course-row {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			justify-items: start;
		}
	}
	.course-row + .course-row {
		border-top: 1px solid var(--border);
	}
	.course-link {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		gap: 0.6rem;
		font-weight: 550;
		min-width: 0;
		overflow-wrap: anywhere;
		line-height: 1.4;
	}
	.course-link:hover {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.course-link :global(svg) {
		width: 0.95rem;
		flex-shrink: 0;
		color: var(--muted-foreground);
	}
	@container directory (width < 48rem) {
		.links-directory > li {
			grid-template-columns: 1fr;
			gap: 0.7rem;
		}
		.course-row {
			border-top: 1px solid var(--border);
			align-items: flex-start;
			flex-wrap: wrap;
		}
	}
</style>
