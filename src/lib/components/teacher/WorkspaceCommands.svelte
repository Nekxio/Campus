<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { page } from '$app/state';
	import { onMount, tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { useWorkspaceNavigation } from '#lib/components/teaching/workspace-navigation.svelte.js';
	import { normalizeSearch, searchTerms, type WorkspaceSearchResult } from '#lib/teaching/workspace-search.js';
	import SearchIcon from '@lucide/svelte/icons/search';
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
	let input = $state<HTMLInputElement | null>(null);
	let list = $state<HTMLDivElement | null>(null);
	let opener: HTMLElement | null = null;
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
	const onShortcut = (event: KeyboardEvent) => {
		if (
			event.repeat ||
			event.isComposing ||
			event.altKey ||
			!(event.metaKey || event.ctrlKey) ||
			event.key.toLowerCase() !== 'k'
		)
			return;
		if (
			!navigation.commandsOpen &&
			document.querySelector('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]')
		)
			return;
		event.preventDefault();
		if (!navigation.commandsOpen && document.activeElement instanceof HTMLElement) opener = document.activeElement;
		navigation.commandsOpen = !navigation.commandsOpen;
	};
	afterNavigate(() => {
		navigation.commandsOpen = false;
	});
	const openFocus = async (event: Event) => {
		event.preventDefault();
		if (!opener && document.activeElement instanceof HTMLElement) opener = document.activeElement;
		await tick();
		input?.focus();
	};
	const closeFocus = (event: Event) => {
		event.preventDefault();
		const target =
			opener?.isConnected && opener !== document.body
				? opener
				: Array.from(document.querySelectorAll<HTMLElement>('[data-command-trigger]')).find(
						(item) => item.getClientRects().length
					);
		target?.focus({ preventScroll: true });
		opener = null;
		query = '';
		response = null;
	};
	const move = (event: KeyboardEvent) => {
		if (event.isComposing || !list) return;
		const links = Array.from(list.querySelectorAll<HTMLAnchorElement>('a[href]'));
		if (!links.length) return;
		const index = links.findIndex((link) => link === document.activeElement);
		if (event.key === 'Enter' && document.activeElement === input) {
			event.preventDefault();
			links[0].click();
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const next =
				index < 0 && event.key === 'ArrowUp'
					? links.length - 1
					: (index + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
			links[next].focus();
		}
	};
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

<svelte:window onkeydown={onShortcut} />
<Dialog.Root bind:open={navigation.commandsOpen}>
	<Dialog.Content
		class="command-dialog gap-2 p-4 sm:max-w-2xl sm:p-5"
		onOpenAutoFocus={openFocus}
		onCloseAutoFocus={closeFocus}
		onkeydown={move}
	>
		<Dialog.Header>
			<Dialog.Title>Rechercher dans Campus</Dialog.Title>
			<Dialog.Description class="sr-only"
				>Recherchez un cours, une classe, un contenu ou une personne. Les flèches parcourent les résultats.</Dialog.Description
			>
		</Dialog.Header>
		<label class="command-input relative block"
			><span class="sr-only">Rechercher dans l’espace enseignant</span><SearchIcon
				aria-hidden="true"
				class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				type="search"
				class="pl-10"
				maxlength={100}
				placeholder="Cours, personne, action…"
				bind:ref={input}
				bind:value={query}
				autocomplete="off"
			/>
		</label>
		<div class="command-results" bind:this={list}>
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
												><strong>{item.title}</strong><small
													>{item.kind}{item.context ? ' · ' + item.context : ''}</small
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
		</div>
		<p class="command-help"><kbd>↑</kbd><kbd>↓</kbd> Parcourir <kbd>↵</kbd> Ouvrir <kbd>Échap</kbd> Fermer</p>
	</Dialog.Content>
</Dialog.Root>

<style>
	:global(.command-dialog) {
		max-height: min(41rem, 85dvh);
		grid-template-areas: 'heading close' 'search search' 'results results' 'help help';
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-rows: auto auto minmax(0, 1fr) auto;
	}
	:global(.command-dialog > [data-slot='dialog-header']) {
		grid-area: heading;
		align-self: center;
	}
	:global(.command-dialog > button) {
		grid-area: close;
		position: static;
		width: clamp(44px, 2.75rem, 60px);
		height: clamp(44px, 2.75rem, 60px);
		min-height: 44px;
	}
	.command-input {
		grid-area: search;
	}
	.command-results {
		grid-area: results;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-gutter: stable;
	}
	.command-results h3 {
		margin: 0.85rem 0.55rem 0.25rem;
		font-size: 0.75rem;
		font-weight: 650;
		color: var(--muted-foreground);
	}
	.command-results p {
		padding: 0.5rem;
		color: var(--muted-foreground);
	}
	.command-results li a {
		display: flex;
		min-height: 2.85rem;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		padding: 0.4rem 0.55rem;
		border-radius: var(--radius-control);
	}
	.command-results li a:is(:hover, :focus-visible) {
		background: var(--accent);
		color: var(--accent-foreground);
		outline-offset: -2px;
	}
	.command-results strong,
	.command-results small {
		display: block;
		overflow-wrap: anywhere;
	}
	.command-results strong {
		font-weight: 550;
	}
	.command-results small {
		color: var(--muted-foreground);
	}
	.command-results :global(svg) {
		width: 0.95rem;
		flex-shrink: 0;
		color: var(--muted-foreground);
	}
	.command-help {
		grid-area: help;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.3rem;
		padding-top: 0.55rem;
		border-top: 1px solid var(--border);
		font-size: 0.72rem;
		color: var(--muted-foreground);
	}
	.command-help kbd:not(:first-child) {
		margin-left: 0.35rem;
	}
	@media (pointer: coarse) {
		.command-help {
			display: none;
		}
	}
	@media (max-height: 34rem) {
		:global(.command-dialog) {
			max-height: calc(100dvh - 1rem);
			padding: clamp(12px, 1rem, 20px);
			row-gap: 0.3rem;
		}
		.command-results h3 {
			margin-block: 0.3rem 0.1rem;
		}
		.command-help {
			display: none;
		}
	}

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
	.command-input :global(input) {
		min-height: 3rem;
		background: var(--card);
		border-radius: var(--radius-control);
		font-size: 1rem;
	}
	.command-results li a strong {
		font-family: var(--font-display);
		font-weight: 610;
	}
	.command-results li a:focus-visible {
		outline: 2px solid var(--ring);
	}
</style>
