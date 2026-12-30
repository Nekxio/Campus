<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import { onMount } from 'svelte';
	import { goto, snapshot } from '$app/navigation';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import SearchIcon from '@lucide/svelte/icons/search';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import PencilRuler from '@lucide/svelte/icons/pencil-ruler';
	import CircleHelp from '@lucide/svelte/icons/circle-help';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import type { PageProps } from './$types';
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import ModulePageNavigation from '#lib/components/teaching/ModulePageNavigation.svelte';
	import CopyLink from '#lib/components/shared/CopyLink.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import FileText from '@lucide/svelte/icons/file-text';
	import LinkIcon from '@lucide/svelte/icons/link';
	import { gradingSelectionQuery } from '#lib/domain/grading-selection.js';
	import { localSearch } from '#lib/teaching/workspace-search.js';
	import { currentAcademicYear } from '#lib/domain/academic-year.js';
	let { data }: PageProps = $props();
	let query = $state('');
	let searchInput = $state<HTMLInputElement | null>(null);
	snapshot({
		capture: () => query,
		restore: (value) => (query = value)
	});
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	const scope = $derived(
		gradingSelectionQuery({
			academicYear: data.context?.academicYear,
			classId: data.context?.classId,
			contextId: data.context?.id
		})
	);
	const section = (name: string, anchor?: string, panel?: string) => {
		const params = new SvelteURLSearchParams(scope);
		if (panel) params.set('contenu', panel);
		params.set('section', name);
		return (resolve('/enseignant/modules/[moduleId]', { moduleId: data.module.id }) +
			'?' +
			params +
			(anchor ? '#' + anchor : '')) as ResolvedPathname;
	};
	const activeContext = $derived(data.context?.academicYear === currentAcademicYear() ? data.context : null);
	const catalogue = $derived([
		{
			id: 'notes',
			group: 'notes',
			title: 'Références privées',
			kind: 'Dossier source et liens',
			href: section('preparation'),
			icon: LinkIcon
		},
		{
			id: 'info',
			group: 'presentation',
			title: 'Informations et objectifs',
			kind: 'Présentation du cours',
			href: section('information'),
			icon: BookOpen
		},
		{
			id: 'instructions',
			group: 'consignes',
			title: 'Consignes et travaux à rendre',
			kind: 'Contenu étudiant',
			href: section('resources', 'module-instructions', 'instructions'),
			icon: FileText
		},
		{
			id: 'course-quiz',
			group: 'quiz',
			title: 'Quiz du cours',
			kind: 'Évaluation',
			href: resolve(`/enseignant/modules/[moduleId]/quiz?${scope}`, { moduleId: data.module.id }),
			icon: CircleHelp
		},
		...data.quizzes.map((quiz) => ({
			...quiz,
			group: 'quiz',
			kind: 'Quiz préparé',
			href: resolve(`/enseignant/modules/[moduleId]/quiz?${scope}&quiz=${quiz.id}`, { moduleId: data.module.id }),
			icon: CircleHelp
		})),
		...data.contents.map((item) => ({
			...item,
			group: item.kind === 'Exercice' ? 'exercices' : 'supports',
			kind: item.private ? 'Document privé' : item.kind,
			href: section(
				'resources',
				(item.kind === 'Exercice' ? 'exercise-' : 'document-') + item.id + '-title',
				item.kind === 'Exercice' ? 'exercises' : 'documents'
			),
			icon: FileText
		})),
		...data.links.map((item) => ({
			...item,
			kind: 'Support et ressource',
			group: 'supports',
			href: section('resources', item.id + '-label', 'links'),
			icon: LinkIcon
		}))
	]);
	const matches = $derived(localSearch(query));
	const selected = $derived(catalogue.filter((item) => matches(item.title + ' ' + item.kind)));
	const lesson = $derived(data.lesson?.id);
	const associated = $derived.by(() => {
		const current = data.lesson;
		if (!current) return [];
		return catalogue.filter(
			(row) =>
				(row.group === 'exercices' && current.exerciseIds.includes(row.id)) ||
				(row.kind === 'Support et ressource' && current.resourceIds.includes(row.id)) ||
				(row.kind === 'Quiz préparé' && current.quizIds.includes(row.id))
		);
	});
	const categories = [
		{
			id: 'presentation',
			icon: BookOpen,
			label: 'Présentation du cours',
			action: 'Modifier la présentation',
			section: 'information'
		},
		{
			id: 'supports',
			icon: FolderOpen,
			label: 'Supports et ressources',
			action: 'Modifier les supports',
			section: 'resources'
		},
		{ id: 'exercices', icon: PencilRuler, label: 'Exercices', action: 'Modifier les exercices', section: 'resources' },
		{
			id: 'consignes',
			icon: FileText,
			label: 'Consignes et travaux à rendre',
			action: 'Modifier les consignes',
			section: 'resources'
		},
		{ id: 'quiz', icon: CircleHelp, label: 'Quiz du cours', action: 'Ouvrir les quiz du cours', section: 'quiz' },
		{
			id: 'notes',
			icon: LinkIcon,
			label: 'Références privées',
			action: 'Modifier les références privées',
			section: 'preparation'
		}
	] as const;
	const active = $derived(
		categories.find((item) => item.id === page.url.searchParams.get('rubrique')) ?? categories[0]
	);
	const categoryHref = (id: string) => {
		const params = new SvelteURLSearchParams(page.url.searchParams.toString());
		params.set('rubrique', id);
		return (resolve('/enseignant/modules/[moduleId]/atelier', { moduleId: data.module.id }) +
			'?' +
			params) as ResolvedPathname;
	};
	const contentTargets: Record<string, { anchor: string; panel: string }> = {
		consignes: { anchor: 'module-instructions', panel: 'instructions' },
		exercices: { anchor: 'course-exercises', panel: 'exercises' },
		supports: { anchor: 'course-links', panel: 'links' }
	};
	const editHref = $derived(
		active.id === 'quiz'
			? resolve(`/enseignant/modules/[moduleId]/quiz?${scope}`, { moduleId: data.module.id })
			: section(active.section, contentTargets[active.id]?.anchor, contentTargets[active.id]?.panel)
	);
	const resources = $derived(catalogue.filter((item) => item.group === 'supports'));
	const exerciseRows = $derived(catalogue.filter((item) => item.group === 'exercices'));
	const preparedQuizzes = $derived(catalogue.filter((item) => item.kind === 'Quiz préparé'));
	const quizAssessments = $derived(data.evaluations.filter((item) => item.kind === 'quiz'));
	const queryActive = $derived(Boolean(query.trim()));
	const displayed = $derived(
		queryActive
			? selected
			: active.id === 'supports'
				? resources.filter((row) => !associated.includes(row))
				: exerciseRows
	);
</script>

<PageHead title={data.module.title + ' · Atelier'} description="Préparer, partager et évaluer ce cours." />
<div class="course-workspace page-sections">
	<ModulePageNavigation
		moduleId={data.module.id}
		moduleTitle={data.module.title}
		currentPage="overview"
		contextId={data.context?.id}
		classId={data.context?.classId}
		academicYear={data.context?.academicYear}
	>
		<header class="workshop-heading">
			<div class="workshop-identity">
				<TeachingObject kind="course" />
				<div>
					<h1 class="page-title">{data.module.title}</h1>
					<p class="course-context">
						{data.context
							? data.context.className + ' · ' + data.context.academicYear
							: 'Cours sans classe associée'}{data.module.pausedAt ? ' · En pause' : ''}
					</p>
				</div>
			</div>
			<div class="workshop-actions flex flex-wrap gap-2">
				{#if lesson}<Button href={section('planning', lesson + '-title')}
						>Consulter la séance sélectionnée<ArrowUpRight data-icon="inline-end" /></Button
					>{/if}
				<Button variant="outline" href={section('resources', undefined, 'links')}>Préparer le contenu</Button>
			</div>
		</header>
	</ModulePageNavigation>
	<div class="course-layout">
		<aside class="workshop-index" aria-labelledby="course-fund">
			<h2 id="course-fund">Contenus du cours</h2>
			<nav aria-label="Rubriques de préparation" class="category-index">
				{#each categories as group (group.id)}
					<a
						href={categoryHref(group.id)}
						data-kind={group.id}
						aria-current={active.id === group.id && !queryActive ? 'location' : undefined}
						onclick={() => (query = '')}
					>
						<group.icon aria-hidden="true" /><span>{group.label}</span>
						{#if group.id === 'supports'}<small>{resources.length}</small>{:else if group.id === 'exercices'}<small
								>{exerciseRows.length}</small
							>{/if}
					</a>
				{/each}
			</nav>
			<div class="compact-index">
				<label for="workshop-category" class="sr-only">Rubrique de préparation</label>
				<NativeSelect.Root
					id="workshop-category"
					disabled={!ready}
					value={active.id}
					class="w-full"
					onchange={(event) => {
						query = '';
						void goto(categoryHref(event.currentTarget.value));
					}}
				>
					{#each categories as group (group.id)}<NativeSelect.Option value={group.id}>{group.label}</NativeSelect.Option
						>{/each}
				</NativeSelect.Root>
			</div>
		</aside>
		<div class="working-page">
			<div class="workshop-toolbar">
				<label class="workshop-search"
					><span class="sr-only">Rechercher un contenu dans l’atelier</span><SearchIcon aria-hidden="true" /><Input
						type="search"
						disabled={!ready}
						placeholder="Rechercher un contenu…"
						bind:ref={searchInput}
						bind:value={query}
					/></label
				>
				{#if queryActive}
					<Button
						variant="ghost"
						size="icon"
						aria-label="Effacer la recherche"
						onclick={() => {
							query = '';
							searchInput?.focus();
						}}><XIcon aria-hidden="true" /></Button
					>
				{/if}
				<p class="sr-only" role="status">
					{#if queryActive && displayed.length}{displayed.length} résultat{displayed.length > 1 ? 's' : ''}{/if}
				</p>
			</div>
			<section aria-labelledby="workshop-detail" class="active-page">
				<div class="page-heading">
					<h2 id="workshop-detail">{queryActive ? 'Résultats de recherche' : active.label}</h2>
					{#if !queryActive}<Button variant="link" class="min-h-11 px-0" href={editHref}
							>{active.action}<ArrowUpRight aria-hidden="true" data-icon="inline-end" /></Button
						>{/if}
				</div>
				{#if queryActive || active.id === 'supports' || active.id === 'exercices'}
					{#if active.id === 'supports' && !queryActive && associated.length && data.lesson}
						<h3>{data.lesson.title}</h3>
						{@render rows(associated, true)}
						{#if displayed.length}<h3 class="mt-6">Autres supports du cours</h3>{/if}
					{/if}
					{#if displayed.length}{@render rows(
							displayed
						)}{:else if queryActive || active.id !== 'supports' || !associated.length}<p
							class="empty-note"
							role="status"
						>
							{queryActive
								? 'Aucun contenu ne correspond à cette recherche.'
								: active.id === 'supports'
									? 'Aucun support ni ressource.'
									: 'Aucun exercice préparé.'}
						</p>
					{/if}
				{:else if active.id === 'presentation'}
					{#if data.module.description}<p class="course-intro">{data.module.description}</p>{/if}
					{#if data.module.objectives.length}<h3>Objectifs</h3>
						<ul class="outline-objectives">
							{#each data.module.objectives as objective, index (index)}<li>{objective}</li>{/each}
						</ul>{:else if !data.module.description}<p class="empty-note">
							Présentation et objectifs à compléter.
						</p>{/if}
					{#if resources.length}<div class="sample-heading">
							<h3>Supports et ressources</h3>
							{#if resources.length > 3}<Button variant="link" class="min-h-11 px-0" href={categoryHref('supports')}
									>Tout voir ({resources.length})</Button
								>{/if}
						</div>
						{@render rows(resources.slice(0, 3))}{/if}
				{:else if active.id === 'notes'}
					{#if data.module.sourcePath}<h3>Dossier source local</h3>
						<p class="note-preview">{data.module.sourcePath}</p>{/if}
					{#if data.module.sourceLinks.length}
						<p id="private-source-link-description" class="sr-only">S’ouvre dans un nouvel onglet.</p>
						<ul class="flex flex-col items-start gap-1">
							{#each data.module.sourceLinks as link, index (index)}
								<li class="max-w-full min-w-0">
									<Button
										href={link.url}
										target="_blank"
										rel="noopener noreferrer"
										variant="link"
										class="min-h-11 max-w-full"
										aria-describedby="private-source-link-description"
									>
										<span class="min-w-0 wrap-anywhere whitespace-normal">{link.label}</span>
										<ArrowUpRight aria-hidden="true" data-icon="inline-end" />
									</Button>
								</li>
							{/each}
						</ul>
					{:else if !data.module.sourcePath}<p class="empty-note">Aucune référence privée enregistrée.</p>{/if}
				{:else if active.id === 'consignes'}
					{#if data.module.instructions}<h3>Consignes générales</h3>
						<p class="note-preview">{data.module.instructions}</p>{/if}
					{#if data.module.projectInstructions}<h3>Consignes du projet</h3>
						<p class="note-preview">{data.module.projectInstructions}</p>{/if}
					{#if !data.module.instructions && !data.module.projectInstructions}<p class="empty-note">
							Aucune consigne renseignée.
						</p>{/if}
				{:else if active.id === 'quiz'}
					{#if preparedQuizzes.length}{@render rows(preparedQuizzes)}{:else}<p class="empty-note">
							Aucun quiz préparé pour cette classe.
						</p>{/if}
					{#if quizAssessments.length}<h3>Barème des quiz</h3>
						<ul class="quiz-lines">
							{#each quizAssessments as quiz (quiz.id)}<li>{quiz.title}</li>{/each}
						</ul>{/if}
					<Button href={resolve('/enseignant/quiz')} variant="link">Bibliothèque de quiz</Button>
				{/if}
			</section>
		</div>
	</div>
	<div class="course-aside">
		<section>
			<h2 class="panel-title">Classe et calendrier</h2>
			{#if data.context}<a
					class="detail-action"
					href={activeContext
						? resolve(`/enseignant/classes?classe=${data.context.classId}`)
						: resolve(`/enseignant/classes/annees?annee=${data.context.academicYear}`)}
					>{data.context.className}<ArrowUpRight aria-hidden="true" /></a
				>{/if}
			<a class="detail-action" href={section('planning')}
				>{data.context ? 'Voir le planning' : 'Associer une classe'}<ArrowUpRight aria-hidden="true" /></a
			>
		</section>
		<section>
			<h2 class="panel-title">Évaluations et suivi</h2>
			<a class="detail-action" href={section('resources', 'course-dossiers', 'instructions')}
				>Dossiers à remettre<ArrowUpRight aria-hidden="true" /></a
			>
			<a
				class="detail-action"
				href={resolve(`/enseignant/modules/[moduleId]/quiz?${scope}`, { moduleId: data.module.id })}
				>Quiz du cours<ArrowUpRight aria-hidden="true" /></a
			>
			{#if active.id !== 'quiz'}<a class="detail-action" href={resolve('/enseignant/quiz')}
					>Bibliothèque de quiz<ArrowUpRight aria-hidden="true" /></a
				>{/if}
			{#if activeContext}
				{#each data.evaluations.filter((item) => item.kind === 'oral') as oral (oral.id)}<a
						class="detail-action"
						href={resolve('/enseignant/notation/[contextId]/soutenance/[assessmentId]', {
							contextId: activeContext.id,
							assessmentId: oral.id
						})}>Soutenance · {oral.title}<ArrowUpRight aria-hidden="true" /></a
					>{/each}
			{/if}
		</section>
		<section>
			<h2 class="panel-title">Accès étudiant</h2>
			{#if data.publishedPath}<a
					class="detail-action"
					href={resolve(data.publishedPath.slice(1) as `modules/${string}`)}
					>Lire la page étudiante<ArrowUpRight aria-hidden="true" /></a
				><CopyLink href={resolve(data.publishedPath.slice(1) as `modules/${string}`)} label="Copier le lien du cours" />
			{:else}<a
					class="detail-action"
					href={resolve(`/enseignant/modules/[moduleId]/publication?${scope}`, { moduleId: data.module.id })}
					>Voir les options de partage<ArrowUpRight aria-hidden="true" /></a
				>{/if}
		</section>
	</div>
</div>

{#snippet rows(items: typeof catalogue, forLesson = false)}
	<ul class="course-rows">
		{#each items as item (item.kind + item.id)}
			{@const external = forLesson && 'url' in item && typeof item.url === 'string' ? item.url : undefined}
			{#snippet label()}
				<item.icon aria-hidden="true" /><span
					><strong>{item.title}</strong>{#if external}<small>Ouvrir dans un nouvel onglet</small
						>{:else if queryActive || (item.kind !== 'Support et ressource' && item.kind !== 'Exercice')}<small
							>{item.kind}</small
						>{/if}</span
				><ArrowUpRight aria-hidden="true" />
			{/snippet}
			<li>
				{#if external}
					<a href={external} target="_blank" rel="external noopener noreferrer">{@render label()}</a>
				{:else}
					<a href={item.href}>{@render label()}</a>
				{/if}
			</li>{/each}
	</ul>
{/snippet}

<style>
	.workshop-heading,
	.page-heading,
	.sample-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 0.45rem 1.5rem;
	}
	.workshop-identity {
		display: flex;
		align-items: center;
		gap: clamp(0.65rem, 2vw, 1.3rem);
	}
	.workshop-identity,
	.workshop-identity > div,
	.working-page,
	.workshop-index,
	.active-page,
	.course-aside {
		min-width: 0;
	}
	.workshop-identity :global(.teaching-object) {
		--object-size: clamp(3.1rem, 6vw, 4.7rem);
	}
	.course-context {
		margin-top: 0.45rem;
		color: var(--muted-foreground);
		font-size: 0.875rem;
	}
	.course-layout {
		display: grid;
		grid-template-columns: clamp(12.5rem, 21%, 16rem) minmax(0, 1fr);
		align-items: start;
		gap: clamp(1.25rem, 2vw, 2.25rem);
	}
	.workshop-index {
		position: sticky;
		top: 5rem;
		align-self: start;
		max-height: calc(100dvh - 6rem);
		overflow-y: auto;
	}
	.workshop-index h2,
	.course-aside h2 {
		font-size: 0.96rem;
		font-weight: 650;
		margin-bottom: 0.75rem;
	}
	.workshop-index h2 {
		padding-block: 0.2rem;
	}
	.category-index {
		display: grid;
		gap: 0.125rem;
	}
	.category-index a {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		padding: 0.55rem 0.7rem;
		border-radius: var(--radius-control);
		font-size: 0.88rem;
		line-height: 1.35;
		color: var(--muted-foreground);
	}
	.category-index a:is(:hover, :focus-visible) {
		background: var(--muted);
		color: var(--foreground);
	}
	.category-index a[aria-current] {
		background: var(--accent);
		color: var(--accent-foreground);
		font-weight: 650;
	}
	.category-index :global(svg),
	.detail-action :global(svg),
	.course-rows :global(svg) {
		width: 1rem;
		height: 1rem;
		flex-shrink: 0;
		color: var(--muted-foreground);
	}
	.category-index [aria-current] :global(svg) {
		color: var(--primary);
	}
	.category-index [data-kind='exercices'] :global(svg) {
		color: var(--practice-foreground);
	}
	.category-index [data-kind='consignes'] :global(svg) {
		color: var(--deadline-foreground);
	}
	.category-index small {
		margin-inline-start: auto;
		font-variant-numeric: tabular-nums;
	}
	.compact-index {
		display: none;
	}
	.workshop-toolbar {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		max-width: 32rem;
		gap: 0.25rem;
		margin-bottom: 1rem;
	}
	.workshop-search {
		position: relative;
		display: block;
		width: 100%;
	}
	.workshop-search :global(input) {
		padding-inline-start: 2.5rem;
		width: 100%;
	}
	.workshop-search :global(input::-webkit-search-cancel-button) {
		appearance: none;
	}
	.workshop-search :global(svg) {
		position: absolute;
		inset-inline-start: 0.85rem;
		top: 50%;
		transform: translateY(-50%);
		width: 1rem;
		height: 1rem;
		pointer-events: none;
		color: var(--muted-foreground);
	}
	.page-heading {
		align-items: center;
	}
	.page-heading h2 {
		font: 565 clamp(1.5rem, 2.1vw, 2.2rem)/1.08 var(--font-display, var(--font-ui));
		letter-spacing: -0.032em;
	}
	.course-intro,
	.note-preview,
	.outline-objectives,
	.empty-note {
		line-height: 1.65;
		max-width: 68ch;
	}
	.course-intro,
	.empty-note,
	.note-preview {
		margin: 0.8rem 0;
	}
	.note-preview {
		white-space: pre-line;
	}
	.empty-note,
	.course-rows small {
		color: var(--muted-foreground);
	}
	.active-page h3 {
		margin: 1.4rem 0 0.45rem;
		font-weight: 650;
	}
	.sample-heading {
		margin-top: 1.55rem;
		align-items: center;
	}
	.sample-heading h3 {
		margin-top: 0;
	}
	.outline-objectives {
		list-style: disc;
		padding-inline-start: 1.25rem;
	}
	.outline-objectives li + li {
		margin-top: 0.35rem;
	}
	.active-page,
	.course-aside {
		overflow-wrap: anywhere;
	}
	.course-rows {
		border-top: 1px solid var(--border);
	}
	.course-rows li + li {
		border-top: 1px solid var(--border);
	}
	.course-rows li:has(a:is(:hover, :focus-visible)) {
		background: var(--muted);
	}
	.course-rows a,
	.detail-action {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
	}
	.course-rows a {
		gap: 0.7rem;
		padding: 0.8rem 0.25rem;
	}
	.course-rows a > span {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		flex: 1;
		min-width: 0;
		gap: 0.12rem 1rem;
	}
	.course-rows a > :global(svg:first-child) {
		color: var(--primary);
	}
	.course-rows a > :global(svg:last-child) {
		width: 0.8rem;
	}
	.course-rows strong {
		font-weight: 560;
	}
	.course-rows a:is(:hover, :focus-visible) strong,
	.detail-action:hover {
		color: var(--primary);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.quiz-lines {
		border-top: 1px solid var(--border);
	}
	.quiz-lines li {
		padding: 0.75rem 0;
	}
	.quiz-lines li + li,
	.detail-action + .detail-action {
		border-top: 1px solid var(--border);
	}
	.course-aside {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: clamp(1.2rem, 4vw, 5.5rem);
		border-top: 1px solid var(--border);
		padding-top: 1.25rem;
	}
	.detail-action {
		justify-content: space-between;
		gap: 0.6rem;
		font-size: 0.86rem;
	}
	@media (max-width: 39.99rem) {
		.workshop-actions,
		.workshop-actions :global([data-slot='button']),
		.course-aside :global([data-copy]) {
			width: 100%;
		}
		.page-heading :global(a) {
			flex-grow: 1;
			justify-content: start;
			text-align: start;
		}
	}
	@media (max-width: 50rem) {
		.course-layout {
			grid-template-columns: 1fr;
			gap: 1.1rem;
		}
		.workshop-index {
			position: static;
			max-height: none;
			overflow: visible;
		}
		.workshop-index h2 {
			padding: 0;
			margin-bottom: 0.4rem;
		}
		.category-index {
			display: none;
		}
		.compact-index {
			display: block;
		}
		.workshop-toolbar {
			margin-bottom: 0.75rem;
		}
		.workshop-toolbar {
			max-width: none;
		}
		.course-aside {
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
		}
	}
	@media (scripting: none) and (max-width: 50rem) {
		.category-index {
			display: grid;
		}
		.compact-index {
			display: none;
		}
	}
</style>
