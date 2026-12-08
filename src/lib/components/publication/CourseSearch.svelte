<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import type { PublicationSnapshot } from '#lib/domain/publication.js';
	import type { CourseHref, CourseLinkClick } from './course-navigation.js';
	import { courseSearchEntries, matchCourseEntries } from './course-search.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { onMount } from 'svelte';
	let {
		snapshot,
		href,
		onCourseLink
	}: { snapshot: PublicationSnapshot; href: CourseHref; onCourseLink: CourseLinkClick } = $props();
	let query = $state('');
	let input = $state<HTMLInputElement | null>(null);
	let used = $state(false);
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	const entries = $derived(used ? courseSearchEntries(snapshot) : []);
	const matches = $derived(matchCourseEntries(entries, query));
	const choose: CourseLinkClick = (event) => {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
		onCourseLink(event);
		query = '';
	};
	const escape = (event: KeyboardEvent) => {
		if (event.key === 'Escape' && query) {
			event.preventDefault();
			query = '';
			input?.focus();
		}
	};
</script>

<div class="course-search" role="search" aria-label="Contenus du cours">
	<label class="course-search-label"
		><SearchIcon aria-hidden="true" />Rechercher dans ce cours
		<Input
			disabled={!ready}
			aria-label="Rechercher dans les contenus du cours"
			onfocus={() => (used = true)}
			oninput={() => (used = true)}
			bind:ref={input}
			type="search"
			bind:value={query}
			onkeydown={escape}
			placeholder="Exercice, consigne, ressource…"
			maxlength={100}
			autocomplete="off"
		/></label
	>
	{#if query.trim()}
		<p role="status">
			{matches.length
				? `${matches.length} résultat${matches.length > 1 ? 's' : ''}${matches.length === 30 ? ' affichés' : ''}`
				: 'Aucun résultat pour cette recherche.'}
		</p>
		{#if matches.length}<ul>
				{#each matches as item, index (index)}
					<li>
						<!-- The reader retains the resolved current pathname and the public snapshot validates external links. -->
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						<a
							href={item.external ?? href(item.destination)}
							target={item.external ? '_blank' : undefined}
							rel={item.external ? 'noopener noreferrer' : undefined}
							onclick={item.external ? undefined : choose}
							onkeydown={escape}
							><span
								><strong>{item.title}</strong><small
									>{item.kind}{item.external ? ' · lien externe, nouvel onglet' : ''}</small
								></span
							><ArrowUpRight aria-hidden="true" /></a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/each}
			</ul>{/if}
	{/if}
</div>

<style>
	.course-search {
		max-width: 46rem;
		margin-block: 0 1.25rem;
		border-block: 1px solid var(--border);
	}
	.course-search-label {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		padding: 0.75rem 0.25rem;
		font-size: 0.86rem;
		font-weight: 600;
	}
	.course-search-label :global(input) {
		flex-basis: 100%;
		margin-top: 0.15rem;
	}
	.course-search :global(svg) {
		width: 1.05rem;
		flex-shrink: 0;
	}
	.course-search p,
	.course-search small {
		font-size: 0.8rem;
		color: var(--muted-foreground);
	}
	.course-search p {
		padding: 0.75rem 0 0.25rem;
	}
	.course-search ul {
		max-height: 20rem;
		overflow: auto;
		overscroll-behavior: contain;
	}
	.course-search li + li {
		border-top: 1px solid var(--border);
	}
	.course-search a {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		min-height: 3rem;
		padding: 0.45rem;
	}
	.course-search a:is(:hover, :focus-visible) {
		background: var(--accent);
		outline-offset: -2px;
	}
	.course-search strong,
	.course-search small {
		display: block;
	}
	.course-search strong {
		font-weight: 550;
	}
</style>
