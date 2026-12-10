<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import CopyLink from '#lib/components/shared/CopyLink.svelte';
	import { resolve } from '$app/paths';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<PageHead title="Liens étudiants" description="Ouvrir ou copier les liens étudiants des classes et des cours." />
<div class="page-sections min-w-0">
	<header class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="page-title">Liens étudiants</h1>
			<p class="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">
				Partagez le répertoire d’une classe ou le lien direct d’un cours.
			</p>
		</div>
		{#if data.publishedClasses.length}<Button variant="outline" href={resolve('/enseignant/modules')}
				>Ouvrir mes cours</Button
			>{/if}
	</header>
	{#if data.publishedClasses.length}
		<ul class="links-directory" aria-label="Classes avec des pages publiées">
			{#each data.publishedClasses as item (item.publicPath)}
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
	{:else}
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
		display: grid;
		gap: clamp(2rem, 4vw, 4rem);
	}
	.links-directory > li {
		border-top: 1px solid var(--border);
		padding-top: 1.2rem;
		display: grid;
		grid-template-columns: minmax(12rem, 0.85fr) minmax(0, 2.2fr);
		gap: clamp(1.5rem, 5vw, 5rem);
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
		font: 575 clamp(1.7rem, 2.8vw, 2.65rem)/1.14 var(--font-display, var(--font-ui));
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
	.course-row + .course-row {
		border-top: 1px solid var(--border);
	}
	.course-link {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		gap: 0.6rem;
		font-weight: 550;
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
	@media (max-width: 47rem) {
		.links-directory > li {
			grid-template-columns: 1fr;
			gap: 0.7rem;
		}
		.course-row {
			align-items: flex-start;
			flex-wrap: wrap;
		}
	}
</style>
