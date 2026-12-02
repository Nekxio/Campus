<script lang="ts">
	import type { Snippet } from 'svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import ContentCard from '#lib/components/shared/ContentCard.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { DossierSection } from '#lib/domain/course-reader-config.js';
	import { formatCourseDeadline } from './course-presentation.js';
	import type { CourseDossier } from './course-reader.js';
	import type { CourseHref, CourseLinkClick } from './course-navigation.js';

	let {
		dossiers,
		selected,
		part,
		idPrefix,
		href,
		onCourseLink,
		instructions,
		rubric,
		submission,
		files,
		children,
		guidance
	}: {
		dossiers: CourseDossier[];
		selected?: CourseDossier;
		part?: DossierSection;
		idPrefix: string;
		href: CourseHref;
		onCourseLink: CourseLinkClick;
		instructions: Snippet<[CourseDossier]>;
		rubric: Snippet<[CourseDossier]>;
		submission: Snippet<[CourseDossier]>;
		files: Snippet<[CourseDossier]>;
		children: Snippet;
		guidance?: Snippet;
	} = $props();
</script>

{#snippet shortcut(dossier: CourseDossier, section: DossierSection, label: string)}
	<Button
		href={href({ tab: 'dossiers', dossier: dossier.id, section })}
		onclick={onCourseLink}
		variant="link"
		class="min-h-11 px-0 underline underline-offset-4"
		aria-current={part === section ? 'location' : undefined}>{label}</Button
	>
{/snippet}

{#if selected}
	{#key selected.id}
		<div class="course-detail flex min-w-0 flex-col gap-5">
			<Button href={href({ tab: 'dossiers' })} onclick={onCourseLink} variant="ghost" class="w-fit px-0">
				<ArrowLeftIcon data-icon="inline-start" aria-hidden="true" />Retour aux dossiers
			</Button>
			<h3 class="panel-title wrap-anywhere" id={`${idPrefix}-dossier-title`} tabindex="-1">{selected.title}</h3>
			<nav class="flex flex-wrap items-center gap-x-5 border-b" aria-label="Dans ce dossier">
				{@render shortcut(selected, 'consignes', 'Sujet')}
				{@render shortcut(selected, 'bareme', 'À rendre et notation')}
				{@render shortcut(selected, 'remise', 'Remise')}
			</nav>
			<section class="flex min-w-0 flex-col gap-3">
				<h4 id={`${idPrefix}-dossier-consignes`} class="item-title" tabindex="-1">Sujet</h4>
				{@render instructions(selected)}
			</section>
			<section class="flex min-w-0 flex-col gap-3 border-t pt-5">
				<h4 id={`${idPrefix}-dossier-bareme`} class="item-title" tabindex="-1">À rendre et notation</h4>
				{@render rubric(selected)}
			</section>
			<section class="flex min-w-0 flex-col gap-3 border-t pt-5">
				<h4 id={`${idPrefix}-dossier-remise`} class="item-title" tabindex="-1">Remise</h4>
				{@render submission(selected)}
			</section>
			{#if selected.resources.length}
				<section class="flex min-w-0 flex-col gap-2 border-t pt-5">
					<h4 id={`${idPrefix}-dossier-fichiers`} class="item-title" tabindex="-1">Fichiers du dossier</h4>
					{@render files(selected)}
				</section>
			{/if}
		</div>
	{/key}
{:else}
	{#if dossiers.length}
		<ul class="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2">
			{#each dossiers as dossier (dossier.id)}
				<li class="min-w-0">
					<ContentCard kind="static" title={dossier.title} icon={FolderIcon} metadataAtBottom>
						{#snippet metadata()}
							{#if dossier.deadline}
								Remise le
								<time datetime={dossier.deadline.dueAt}>{formatCourseDeadline(dossier.deadline.dueAt)}</time>
							{:else}
								Aucune échéance indiquée
							{/if}
						{/snippet}
						{#snippet actions()}
							<Button
								id={`${idPrefix}-dossier-${dossier.id}`}
								href={href({ tab: 'dossiers', dossier: dossier.id })}
								onclick={onCourseLink}
								variant="link"
								class="px-0 text-start underline"
							>
								{#if dossier.semester}
									Ouvrir le dossier {dossier.semester}
								{:else}
									Ouvrir le dossier<span class="sr-only"> · {dossier.title}</span>
								{/if}
							</Button>
						{/snippet}
					</ContentCard>
				</li>
			{/each}
		</ul>
	{/if}
	{@render children()}
{/if}
{@render guidance?.()}

<style>
	[id][tabindex='-1'] {
		scroll-margin-block-start: 1.5rem;
	}
</style>
