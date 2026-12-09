<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import SearchDialog from '#lib/components/shared/SearchDialog.svelte';
	import { useWorkspaceNavigation } from '#lib/components/teaching/workspace-navigation.svelte.js';
	import { normalizeSearch, searchTerms, type WorkspaceSearchResult } from '#lib/teaching/workspace-search.js';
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
		{ title: 'Notation', href: '/enseignant/notation', context: 'Corrections et résultats' },
		{ title: 'Propositions', href: '/enseignant/propositions', context: 'Travail des assistants' },
		{ title: 'Liens étudiants', href: '/enseignant/vue-etudiante', context: 'Accès aux cours' },
		{ title: 'Années scolaires', href: '/enseignant/classes/annees', context: 'Historique et clôture' },
		{ title: 'Applications connectées', href: '/enseignant/applications', context: 'Calendrier et assistants' },
		{ title: 'Compte', href: '/enseignant/compte', context: 'Profil et accès' },
		{ title: 'Accueil', href: '/', context: 'Calendrier et échéances' }
	] as const;
	let query = $state('');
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
	const actions = $derived(
		destinations.filter((item) =>
			searchTerms(text).every((term) => normalizeSearch(item.title + ' ' + item.context).includes(term))
		)
	);
	const activeSearch = $derived(text.length >= 2);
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
		if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) navigation.commandsOpen = false;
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
	placeholder="Cours, personne, action…"
	onClose={() => (response = null)}
>
	{#if activeSearch}
		<h3>Résultats de recherche</h3>
		{#if !result}<p role="status">Recherche en cours…</p>
		{:else if result.status === 401 || result.status === 403}<p role="alert">
				La session ne permet plus cette recherche. <a href={resolve('/connexion')}>Se reconnecter</a>
			</p>
		{:else if result.status !== 200}<p role="alert">La recherche est indisponible.</p>
			<Button variant="outline" onclick={() => retry++}>Réessayer</Button>
		{:else if !result.matches.length}<p role="status">Aucun objet trouvé pour « {text} ».</p>
		{:else}<p class="sr-only" role="status">{result.matches.length} résultats affichés.</p>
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
