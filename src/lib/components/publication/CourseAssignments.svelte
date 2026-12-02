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
		children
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
	} = $props();
</script>

{#snippet shortcut(dossier: CourseDossier, section: DossierSection, label: string)}
	<Button
		href={href({ tab: 'consignes', dossier: dossier.id, section })}
		onclick={onCourseLink}
		variant="link"
		class="min-h-11 px-0 underline underline-offset-4"
		aria-current={part === section ? 'location' : undefined}>{label}</Button
	>
{/snippet}

{#if selected}
	<div class="course-detail flex min-w-0 flex-col gap-5">
		<Button href={href({ tab: 'consignes' })} onclick={onCourseLink} variant="ghost" class="w-fit px-0">
			<ArrowLeftIcon data-icon="inline-start" aria-hidden="true" />Retour aux dossiers
		</Button>
		<h3 class="panel-title" id={`${idPrefix}-dossier-title`} tabindex="-1">{selected.title}</h3>
		<nav class="flex flex-wrap items-center gap-x-5 border-b" aria-label="Dans ce dossier">
			{#if selected.instructions.length}{@render shortcut(selected, 'consignes', 'Consignes')}{/if}
			{#if selected.rubric || selected.rubricNotes.length}{@render shortcut(selected, 'bareme', 'Barème')}{/if}
			{#if selected.deadline}{@render shortcut(selected, 'remise', 'Remise')}{/if}
			{#if selected.resources.length}{@render shortcut(selected, 'fichiers', 'Fichiers')}{/if}
		</nav>
		{#if selected.instructions.length}
			<section class="flex min-w-0 flex-col gap-3">
				<h4 id={`${idPrefix}-dossier-consignes`} class="dossier-instructions-title item-title" tabindex="-1">
					Consignes
				</h4>
				{@render instructions(selected)}
			</section>
		{/if}
		{#if selected.rubric || selected.rubricNotes.length}
			<section class="flex min-w-0 flex-col gap-3 border-t pt-5">
				<h4 id={`${idPrefix}-dossier-bareme`} class="item-title" tabindex="-1">Barème du dossier</h4>
				{@render rubric(selected)}
			</section>
		{/if}
		{#if selected.deadline}
			<section class="flex min-w-0 flex-col gap-3 border-t pt-5">
				<h4 id={`${idPrefix}-dossier-remise`} class="item-title" tabindex="-1">Échéance et remise</h4>
				{@render submission(selected)}
			</section>
		{/if}
		{#if selected.resources.length}
			<section class="flex min-w-0 flex-col gap-2 border-t pt-5">
				<h4 id={`${idPrefix}-dossier-fichiers`} class="item-title" tabindex="-1">Fichiers du dossier</h4>
				{@render files(selected)}
			</section>
		{/if}
	</div>
{:else}
	{#if dossiers.length}
		<section class="flex flex-col gap-3">
			<h3 class="panel-title">Dossiers à remettre</h3>
			<ul class="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2">
				{#each dossiers as dossier (dossier.id)}
					<li class="min-w-0">
						<ContentCard
							kind="link"
							id={`${idPrefix}-dossier-${dossier.id}`}
							title={dossier.title}
							heading="h4"
							icon={FolderIcon}
							metadataAtBottom
							href={href({ tab: 'consignes', dossier: dossier.id })}
							onclick={onCourseLink}
						>
							{#snippet metadata()}
								{#if dossier.totals.criteria}
									<span class="block">
										{dossier.totals.criteria} critère{dossier.totals.criteria > 1 ? 's' : ''}
										· {dossier.totals.points} point{dossier.totals.points > 1 ? 's' : ''}
									</span>
								{/if}
								{#if dossier.deadline}
									Remise le <time datetime={dossier.deadline.dueAt}>{formatCourseDeadline(dossier.deadline.dueAt)}</time
									>
								{/if}
							{/snippet}
						</ContentCard>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
	{@render children()}
{/if}

<style>
	[id][tabindex='-1'] {
		scroll-margin-block-start: 1.5rem;
	}
	.dossier-instructions-title[id][tabindex='-1'] {
		scroll-margin-block-start: 10rem;
	}
</style>
