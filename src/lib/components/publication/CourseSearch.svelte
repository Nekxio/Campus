<script lang="ts">
	import { onMount } from 'svelte';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import type { PublicationSnapshot } from '#lib/domain/publication.js';
	import SearchDialog from '#lib/components/shared/SearchDialog.svelte';
	import SearchTrigger from '#lib/components/shared/SearchTrigger.svelte';
	import type { CourseHref, CourseLinkClick } from './course-navigation.js';
	import { courseSearchEntries, matchCourseEntries } from './course-search.js';

	let {
		snapshot,
		href,
		onCourseLink
	}: { snapshot: PublicationSnapshot; href: CourseHref; onCourseLink: CourseLinkClick } = $props();

	let ready = $state(false);
	let open = $state(false);
	let query = $state('');
	let followingResult = $state(false);
	const entries = $derived(open ? courseSearchEntries(snapshot) : []);
	const matches = $derived(matchCourseEntries(entries, query));

	onMount(() => {
		ready = true;
	});

	const choose = (event: MouseEvent, external?: string) => {
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		)
			return;
		followingResult = !external;
		open = false;
		if (!external) onCourseLink(event);
	};
</script>

<SearchTrigger label="Rechercher dans ce cours" disabled={!ready} onclick={() => (open = true)} />
<SearchDialog
	bind:open
	bind:query
	title="Rechercher dans ce cours"
	description="Recherchez dans le contenu de ce module. Les flèches parcourent les résultats."
	inputLabel="Rechercher dans les contenus du cours"
	placeholder="Exercice, consigne, ressource…"
	restoreFocus={!followingResult}
	onClose={() => (followingResult = false)}
>
	{#if query.trim()}
		{#if matches.length}
			<h3>Résultats de recherche</h3>
			<p class="sr-only" role="status">
				{matches.length}
				{matches.length === 1 ? 'résultat affiché' : 'résultats affichés'}.
			</p>
			<ul>
				{#each matches as item (item)}
					<li>
						<!-- The current reader resolves internal routes and the public snapshot validates external links. -->
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						<a
							href={item.external ?? href(item.destination)}
							target={item.external ? '_blank' : undefined}
							rel={item.external ? 'noopener noreferrer' : undefined}
							onclick={(event) => choose(event, item.external)}
						>
							<span>
								<strong>{item.title}</strong>
								<small>{item.kind}{item.external ? ' · lien externe, nouvel onglet' : ''}</small>
							</span>
							<ArrowUpRight aria-hidden="true" />
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/each}
			</ul>
		{:else}
			<p role="status">Aucun résultat pour cette recherche.</p>
		{/if}
	{/if}
</SearchDialog>
