<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import SearchDialog from '#lib/components/shared/SearchDialog.svelte';
	import { useWorkspaceNavigation } from '#lib/components/teaching/workspace-navigation.svelte.js';
	import { localSearch, type WorkspaceSearchResult } from '#lib/teaching/workspace-search.js';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import { z } from 'zod';

	const navigation = useWorkspaceNavigation();
	onMount(() => {
		navigation.commandsReady = true;
		return () => {
			navigation.commandsReady = false;
		};
	});
	const destinations = [
		{ title: 'Mes cours', href: '/enseignant/modules', context: 'Préparer un cours' },
		{ title: 'Créer un cours', href: '/enseignant/modules/nouveau', context: 'Préparation' },
		{ title: 'Mes classes', href: '/enseignant/classes', context: 'Étudiants et effectifs' },
		{ title: 'Bibliothèque de quiz', href: '/enseignant/quiz', context: 'Préparer et lancer un quiz' },
		{ title: 'Notation', href: '/enseignant/notation', context: 'Notes, corrections et résultats' },
		{ title: 'Liens étudiants', href: '/enseignant/vue-etudiante', context: 'Accès aux cours' },
		{ title: 'Années scolaires', href: '/enseignant/classes/annees', context: 'Fin d’année, historique et clôture' },
		{ title: 'Applications connectées', href: '/enseignant/applications', context: 'Calendrier et assistants' },
		{ title: 'Compte', href: '/enseignant/compte', context: 'Profil et accès' },
		{ title: 'Accueil', href: '/', context: 'Mon atelier, calendrier et échéances' }
	] as const;
	const sections = [
		{ title: 'Informations personnelles', href: '/enseignant/compte#profile-heading', context: 'Nom et prénom' },
		{
			title: 'Calendrier de l’école',
			href: '/enseignant/applications#school-calendar-heading',
			context: 'Abonnement et synchronisation'
		},
		{
			title: 'Applications autorisées',
			href: '/enseignant/applications#authorized-applications-heading',
			context: 'Droits accordés'
		},
		{ title: 'Activité récente', href: '/enseignant/applications#activity-heading', context: 'Historique des accès' },
		{
			title: 'Connecter un assistant',
			href: '/enseignant/applications#assistant-connection-heading',
			context: 'Codex et Claude'
		}
	] as const;
	let query = $state('');
	let anchor = $state<HTMLElement | null>(null);
	let retry = $state(0);
	let response = $state<{ key: string; matches: WorkspaceSearchResult[]; status: number } | null>(null);
	const moduleId = $derived(page.params.moduleId ?? page.url.searchParams.get('module') ?? undefined);
	const text = $derived(query.trim());
	const key = $derived(JSON.stringify([text, moduleId, retry]));
	const result = $derived(response?.key === key ? response : null);
	const resultGroups = $derived.by(() => {
		const groups = new SvelteMap<string, WorkspaceSearchResult[]>();
		for (const match of result?.matches ?? []) {
			const members = groups.get(match.kind);
			if (members) members.push(match);
			else groups.set(match.kind, [match]);
		}
		return [...groups];
	});
	const activeSearch = $derived(text.length >= 2);
	const actions = $derived.by(() => {
		const matches = localSearch(text);
		const entries = activeSearch ? [...destinations, ...sections] : destinations;
		return entries.filter((item) => matches(item.title + ' ' + item.context));
	});
	const onlyActions = $derived(result?.status === 200 && !result.matches.length && actions.length > 0);
	const searchResponse = z.object({
		matches: z
			.array(
				z.object({
					title: z.string(),
					kind: z.string(),
					context: z.string(),
					href: z.string().startsWith('/enseignant/')
				})
			)
			.max(30)
	});
	const choose = (event: MouseEvent) => {
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		)
			return;
		const link = event.currentTarget;
		if (
			link instanceof HTMLAnchorElement &&
			link.hash &&
			link.pathname === page.url.pathname &&
			link.search === page.url.search
		)
			anchor = document.getElementById(link.hash.slice(1));
		navigation.commandsOpen = false;
	};
	$effect(() => {
		if (!navigation.commandsOpen || !activeSearch) return;
		const request = { key, query: text, moduleId };
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const result = await fetch('/api/enseignant/recherche', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ query: request.query, moduleId: request.moduleId }),
					signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
					cache: 'no-store'
				});
				const matches = result.ok ? searchResponse.parse(await result.json()).matches : [];
				if (!controller.signal.aborted) response = { key: request.key, status: result.status, matches };
			} catch {
				if (!controller.signal.aborted) response = { key: request.key, status: 503, matches: [] };
			}
		}, 180);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});
</script>

<SearchDialog
	bind:open={navigation.commandsOpen}
	bind:query
	title="Rechercher dans Campus"
	description="Recherchez un cours, une classe, un contenu ou une personne. Les flèches parcourent les résultats."
	inputLabel="Rechercher dans l’espace enseignant"
	placeholder="Cours, nom…"
	restoreFocus={!anchor}
	onClose={() => {
		anchor?.focus({ preventScroll: true });
		anchor = null;
		response = null;
	}}
>
	{#if activeSearch}
		{#if !onlyActions}<h3>Résultats de recherche</h3>{/if}
		{#if !result}<p role="status">Recherche en cours…</p>
		{:else if result.status === 401 || result.status === 403}<p role="alert">
				La session ne permet plus cette recherche. <a href={resolve('/connexion')}>Se reconnecter</a>
			</p>
		{:else if result.status !== 200}<p role="alert">La recherche est indisponible.</p>
			<Button variant="outline" onclick={() => retry++}>Réessayer</Button>
		{:else if onlyActions}<p class="sr-only" role="status">
				{actions.length === 1 ? '1 action rapide disponible.' : `${actions.length} actions rapides disponibles.`}
			</p>
		{:else if !result.matches.length}<p role="status">Aucun résultat. Essayez un cours, une classe ou un nom.</p>
		{:else}<p class="sr-only" role="status">
				{result.matches.length === 1 ? '1 résultat affiché.' : `${result.matches.length} résultats affichés.`}
			</p>
			{#each resultGroups as [kind, matches] (kind)}
				<section class="result-kind" aria-label={kind}>
					<h4>{kind}</h4>
					<ul>
						{#each matches as item (item.kind + item.href + item.title)}
							<li>
								<a href={(resolve('/') + item.href.slice(1)) as ResolvedPathname} onclick={choose}
									><span
										><strong>{item.title}</strong><small>{item.kind}{item.context ? ' · ' + item.context : ''}</small
										></span
									><ArrowUpRight aria-hidden="true" /></a
								>
							</li>
						{/each}
					</ul>
				</section>{/each}
		{/if}
	{:else if text && !actions.length}
		<p role="status">Saisissez au moins deux caractères pour lancer la recherche.</p>
	{/if}
	{#if actions.length}<h3>Actions rapides</h3>
		<ul>
			{#each actions as item (item.href)}<li>
					<a href={resolve(item.href)} onclick={choose}
						><span><strong>{item.title}</strong><small>{item.context}</small></span><ArrowUpRight
							aria-hidden="true"
						/></a
					>
				</li>{/each}
		</ul>{/if}
</SearchDialog>

<style>
	.result-kind h4 {
		padding: 0.6rem 0.65rem 0.25rem;
		font-size: 0.74rem;
		line-height: 1.35;
		color: var(--primary);
		font-weight: 620;
	}
	.result-kind + .result-kind {
		margin-top: 0.35rem;
		border-top: 1px solid var(--border);
	}
</style>
