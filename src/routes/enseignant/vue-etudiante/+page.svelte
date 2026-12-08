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
							<p class="directory-year">{item.academicYear}</p>
							<h2 class="section-title">{item.className}</h2>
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
		gap: 2rem;
	}
	.directory-heading,
	.course-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.3rem 1.5rem;
	}
	.directory-heading {
		border-bottom: 2px solid var(--foreground);
		padding-block: 0.2rem 0.8rem;
	}
	.directory-year {
		color: var(--muted-foreground);
		font-size: 0.8rem;
		font-variant-numeric: tabular-nums;
		margin-bottom: 0.2rem;
	}
	.directory-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0.4rem;
	}
	.course-row {
		padding-block: 0.55rem;
		border-bottom: 1px solid var(--border);
	}
	.course-link {
		display: inline-flex;
		min-height: 2.75rem;
		align-items: center;
		gap: 0.6rem;
		color: var(--primary);
		font-weight: 550;
		overflow-wrap: anywhere;
	}
	.course-link:hover {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.course-link :global(svg) {
		width: 0.95rem;
		flex-shrink: 0;
	}
	@media (max-width: 40rem) {
		.directory-heading {
			align-items: flex-start;
			flex-direction: column;
			gap: 0.9rem;
		}
		.course-row {
			align-items: flex-start;
			flex-direction: column;
		}
	}
</style>
