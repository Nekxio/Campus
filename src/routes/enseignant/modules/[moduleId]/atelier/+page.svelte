<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import type { PageProps } from './$types';
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import ModulePageNavigation from '#lib/components/teaching/ModulePageNavigation.svelte';
	import CopyLink from '#lib/components/shared/CopyLink.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import FileText from '@lucide/svelte/icons/file-text';
	import LinkIcon from '@lucide/svelte/icons/link';
	import { gradingSelectionQuery } from '#lib/domain/grading-selection.js';
	import { normalizeSearch } from '#lib/teaching/workspace-search.js';
	import { currentAcademicYear } from '#lib/domain/academic-year.js';
	let { data }: PageProps = $props();
	let query = $state('');
	const scope = $derived(
		gradingSelectionQuery({
			academicYear: data.context?.academicYear,
			classId: data.context?.classId,
			contextId: data.context?.id
		})
	);
	const section = (name: string, anchor?: string) => {
		const params = new SvelteURLSearchParams(scope);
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
			title: 'Notes privées',
			kind: 'Préparation personnelle',
			href: section('preparation'),
			icon: NotebookPen
		},
		{
			id: 'info',
			title: 'Informations et objectifs',
			kind: 'Présentation du cours',
			href: section('information'),
			icon: BookOpen
		},
		{
			id: 'instructions',
			title: 'Consignes et travaux à rendre',
			kind: 'Contenu étudiant',
			href: section('resources', 'module-instructions'),
			icon: FileText
		},
		...data.contents.map((item) => ({
			...item,
			kind: item.private ? 'Document privé' : item.kind,
			href: section('resources', (item.kind === 'Exercice' ? 'exercise-' : 'document-') + item.id + '-title'),
			icon: FileText
		})),
		...data.links.map((item) => ({
			...item,
			kind: 'Support et ressource',
			href: section('resources', item.id + '-label'),
			icon: LinkIcon
		}))
	]);
	const selected = $derived(
		catalogue.filter((item) => normalizeSearch(item.title + ' ' + item.kind).includes(normalizeSearch(query.trim())))
	);
	const lesson = $derived(page.url.searchParams.get('seance'));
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
		<header class="section-header">
			<div class="min-w-0">
				<p class="course-context">
					{data.context
						? data.context.className + ' · ' + data.context.academicYear
						: 'Cours sans classe associée'}{data.module.pausedAt ? ' · En pause' : ''}
				</p>
				<h1 class="page-title">{data.module.title}</h1>
				{#if data.module.description}<p class="course-intro">{data.module.description}</p>{/if}
			</div>
			<Button href={section('resources')}>Préparer le contenu</Button>
		</header>
	</ModulePageNavigation>
	<div class="course-layout">
		<section class="course-catalogue" aria-labelledby="course-fund">
			<h2 id="course-fund" class="section-title">Contenus du cours</h2>
			<label
				><span class="sr-only">Rechercher un contenu dans l’atelier</span><Input
					type="search"
					placeholder="Rechercher un contenu…"
					bind:value={query}
				/></label
			>
			<ul class="course-rows">
				{#each selected as item (item.kind + item.id)}
					<li>
						<a href={item.href}
							><item.icon aria-hidden="true" /><span><strong>{item.title}</strong><small>{item.kind}</small></span
							><ArrowUpRight aria-hidden="true" /></a
						>
					</li>
				{:else}<li class="py-4 supporting-text" role="status">Aucun contenu ne correspond à cette recherche.</li>{/each}
			</ul>
		</section>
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
				<a class="detail-action" href={section('planning', lesson ? lesson + '-title' : undefined)}
					>{lesson
						? 'Consulter la séance sélectionnée'
						: data.context
							? 'Voir le planning'
							: 'Associer une classe'}<ArrowUpRight aria-hidden="true" /></a
				>
			</section>
			<section>
				<h2 class="panel-title">Évaluations et suivi</h2>
				<a
					class="detail-action"
					href={resolve(`/enseignant/modules/[moduleId]/quiz?${scope}`, { moduleId: data.module.id })}
					>Quiz du cours<ArrowUpRight aria-hidden="true" /></a
				>
				<a class="detail-action" href={resolve('/enseignant/quiz')}
					>Bibliothèque de quiz<ArrowUpRight aria-hidden="true" /></a
				>
				{#if activeContext}
					{#each data.evaluations.filter((item) => item.kind === 'oral') as oral (oral.id)}<a
							class="detail-action"
							href={resolve('/enseignant/notation/[contextId]/soutenance/[assessmentId]', {
								contextId: activeContext.id,
								assessmentId: oral.id
							})}>Soutenance · {oral.title}<ArrowUpRight aria-hidden="true" /></a
						>{/each}
					<a class="detail-action" href={resolve(`/enseignant/propositions?contexte=${activeContext.id}`)}
						>Propositions des assistants<ArrowUpRight aria-hidden="true" /></a
					>
				{/if}
			</section>
			<section>
				<h2 class="panel-title">Accès étudiant</h2>
				{#if data.publishedPath}<a
						class="detail-action"
						href={resolve(data.publishedPath.slice(1) as `modules/${string}`)}
						>Lire la page étudiante<ArrowUpRight aria-hidden="true" /></a
					><CopyLink
						href={resolve(data.publishedPath.slice(1) as `modules/${string}`)}
						label="Copier le lien étudiant"
					/>
				{:else}<a
						class="detail-action"
						href={resolve(`/enseignant/modules/[moduleId]/publication?${scope}`, { moduleId: data.module.id })}
						>Voir les options de partage<ArrowUpRight aria-hidden="true" /></a
					>{/if}
			</section>
		</div>
	</div>
</div>

<style>
	.course-context {
		margin-bottom: 0.45rem;
		color: var(--primary);
		font-size: 0.82rem;
		font-weight: 650;
	}
	.course-intro {
		max-width: 65ch;
		margin-top: 0.7rem;
		color: var(--muted-foreground);
		overflow-wrap: anywhere;
	}
	.course-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(14rem, 0.44fr);
		gap: clamp(1.5rem, 4vw, 4rem);
		align-items: start;
	}
	.course-catalogue,
	.course-aside {
		min-width: 0;
	}
	.course-catalogue label {
		display: block;
		margin: 1rem 0;
	}
	.course-rows li {
		border-bottom: 1px solid var(--border);
	}
	.course-rows a,
	.detail-action {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		min-height: 2.75rem;
		overflow-wrap: anywhere;
	}
	.course-rows a {
		padding: 0.65rem 0.35rem;
	}
	.course-rows a:hover,
	.detail-action:hover {
		color: var(--primary);
	}
	.course-rows a > span {
		flex: 1;
		min-width: 0;
	}
	.course-rows strong,
	.course-rows small {
		display: block;
	}
	.course-rows strong {
		font-weight: 550;
	}
	.course-rows small {
		color: var(--muted-foreground);
	}
	.course-rows :global(svg),
	.detail-action :global(svg) {
		width: 1rem;
		color: var(--primary);
		flex-shrink: 0;
	}
	.course-aside {
		display: grid;
		gap: 1.75rem;
		border-inline-start: 1px solid var(--border);
		padding-inline-start: clamp(1rem, 2.5vw, 2rem);
	}
	.detail-action {
		justify-content: space-between;
		border-bottom: 1px solid var(--border);
		font-size: 0.88rem;
	}
	@media (max-width: 59.99rem) {
		.course-layout {
			grid-template-columns: 1fr;
		}
		.course-aside {
			border: 0;
			padding: 0;
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
		}
	}
</style>
