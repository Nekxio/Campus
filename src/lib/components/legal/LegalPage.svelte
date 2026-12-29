<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import type { Snippet } from 'svelte';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import PublicHeader from '#lib/components/publication/PublicHeader.svelte';
	import LegalFooter from './LegalFooter.svelte';
	let {
		title,
		description,
		updated = '2026-11-12',
		sections,
		children
	}: {
		title: string;
		description: string;
		updated?: string;
		sections: { id: string; title: string }[];
		children: Snippet;
	} = $props();
	const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' });
</script>

{#snippet indexLinks()}
	<ul>
		{#each sections as section (section.id)}<li>
				<a href={'#' + section.id}>{section.title}</a>
			</li>{/each}
	</ul>
{/snippet}

<PageHead {title} {description} publicContent />

<div class="legal-document">
	<PublicHeader mainId="legal-content" homeLink />
	<main id="legal-content" tabindex="-1">
		<header>
			<h1 class="page-title">{title}</h1>
			<p class="introduction">{description}</p>
			<p class="updated">Version du <time datetime={updated}>{dateFormat.format(new Date(updated))}</time></p>
		</header>
		<div class="legal-layout">
			<nav aria-label="Sommaire" class="legal-contents">
				<details class="group compact-contents">
					<summary class="flex min-h-11 items-center justify-between gap-3 rounded-control">
						<span class="item-title">Sommaire</span>
						<ChevronDownIcon
							class="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
							aria-hidden="true"
						/>
					</summary>
					{@render indexLinks()}
				</details>
				<div class="wide-contents">
					<h2 class="item-title">Sommaire</h2>
					{@render indexLinks()}
				</div>
			</nav>
			<div
				class="legal-copy prose max-w-none prose-headings:font-semibold prose-code:before:content-none prose-code:after:content-none"
			>
				{@render children()}
			</div>
		</div>
	</main>
	<LegalFooter class="mt-auto" />
</div>

<style>
	.legal-document {
		container: legal / inline-size;
		display: flex;
		flex-direction: column;
		min-height: 100svh;
	}
	.legal-document :global(a.campus-wordmark) {
		min-height: 44px;
	}
	main {
		width: min(calc(100% - 2.5rem), 70ch);
		margin: clamp(2rem, 5vw, 4rem) auto;
		overflow-wrap: anywhere;
	}
	header {
		margin-bottom: 1.5rem;
		border-bottom: 1px solid var(--workspace-divider);
		padding-bottom: 1.5rem;
	}
	h1 {
		font: 500 clamp(2.25rem, 4vw, 3.75rem)/1.07 var(--font-editorial);
		letter-spacing: -0.035em;
		text-wrap: balance;
	}
	.introduction {
		margin-top: 1rem;
		color: var(--muted-foreground);
		line-height: 1.65;
	}
	.updated {
		margin-top: 1rem;
		color: var(--muted-foreground);
		font-size: 0.875rem;
	}
	.legal-contents summary {
		list-style: none;
	}
	.legal-contents summary::-webkit-details-marker {
		display: none;
	}
	.legal-contents ul {
		display: grid;
		gap: 0.25rem;
		margin-top: 0.75rem;
		padding-left: 1.25rem;
		color: var(--muted-foreground);
		list-style: disc;
	}
	.legal-contents a {
		display: block;
		width: fit-content;
		min-height: 2.75rem;
		padding-block: 0.75rem;
		color: inherit;
		font-weight: 400;
		line-height: 1.5;
		text-decoration: none;
	}
	.legal-contents a:hover {
		color: var(--card-foreground);
		text-decoration: underline;
	}
	main :global(a) {
		color: var(--primary);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	main :global(a:hover) {
		color: var(--primary-hover);
	}
	main :global(a:focus-visible) {
		outline: 2px solid var(--ring);
		outline-offset: 4px;
	}
	.legal-copy {
		container: copy / inline-size;
		--tw-prose-body: var(--foreground);
		--tw-prose-headings: var(--foreground);
		--tw-prose-links: var(--primary);
		--tw-prose-bold: var(--foreground);
		--tw-prose-bullets: var(--muted-foreground);
		--tw-prose-code: var(--foreground);
	}
	.legal-copy :global(section) {
		margin-top: 2.5rem;
		scroll-margin-top: 1.5rem;
	}
	.legal-copy :global(p) {
		max-inline-size: var(--legal-reading-measure);
	}
	.legal-copy :global(:is(dd, li)) {
		text-wrap: pretty;
	}
	.legal-copy :global(section + section) {
		padding-top: 2rem;
		border-top: 1px solid var(--border);
	}
	.legal-copy :global(.legal-note),
	.legal-copy :global(dl) {
		margin-top: 1rem;
	}
	.legal-copy :global(dt),
	.legal-copy :global(dd) {
		margin: 0;
		padding: 0;
	}
	.legal-copy :global(.legal-facts > div) {
		display: grid;
		gap: 0.25rem 1.5rem;
		padding-block: 1rem;
	}
	.legal-copy :global(.legal-facts > div + div) {
		border-top: 1px solid var(--border);
	}
	.legal-copy :global(.legal-facts dt) {
		color: var(--muted-foreground);
		font-size: var(--type-supporting);
		font-weight: 500;
		line-height: 1.7;
	}
	.legal-copy :global(.legal-facts dd > ul) {
		margin-top: 0;
	}
	.legal-copy :global(.processing-item) {
		margin-top: 2rem;
		padding-top: 2rem;
		border-top: 1px solid var(--border);
	}
	.legal-copy :global(.processing-item h3) {
		margin-block: 0 0.75rem;
	}
	.legal-copy :global(.processing-item .legal-facts) {
		margin-top: 0;
	}
	.legal-copy :global(.legal-note) {
		padding: 1.25rem;
		border-radius: var(--radius-container);
		background: var(--muted);
	}
	.legal-copy :global(.legal-aside) {
		color: var(--muted-foreground);
	}
	.legal-copy :global(.legal-contact strong) {
		display: block;
		margin-top: 0.5rem;
	}
	.legal-copy :global(.storage-list) {
		margin-block: 1.5rem;
	}
	.legal-copy :global(.storage-list > div) {
		display: grid;
		gap: 0.5rem 1.5rem;
		padding-block: 1.25rem;
		border-top: 1px solid var(--border);
	}
	.legal-copy :global(.storage-list dt) {
		font-weight: 600;
		line-height: 1.5;
	}
	.legal-copy :global(.storage-list code) {
		font-size: var(--type-supporting);
	}
	.legal-copy :global(.storage-duration) {
		color: var(--muted-foreground);
	}
	.legal-copy :global(.storage-duration strong) {
		font-weight: 500;
	}
	@container copy (width >= 32rem) {
		.legal-copy :global(.legal-facts > div) {
			grid-template-columns: 8rem minmax(0, 1fr);
		}
		.legal-copy :global(.storage-list > div) {
			grid-template-columns: minmax(0, 1fr) 12rem;
		}
		.legal-copy :global(.storage-list dt),
		.legal-copy :global(.storage-purpose) {
			grid-column: 1;
		}
		.legal-copy :global(.storage-duration) {
			grid-column: 2;
			grid-row: 1 / 3;
		}
	}
	.legal-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
	}
	.legal-contents {
		align-self: start;
		background: var(--muted);
		border-radius: var(--radius-control);
		padding: 0.5rem 1rem;
	}
	.wide-contents {
		display: none;
	}
	@container legal (width >= 64rem) {
		main {
			width: min(calc(100% - 5rem), 68rem);
			display: grid;
			grid-template-columns: minmax(0, 65ch) minmax(10rem, 16rem);
			align-items: start;
			gap: 0 clamp(2.5rem, 5vw, 5.5rem);
		}
		header {
			grid-column: 1;
		}
		.legal-layout {
			display: contents;
		}
		.legal-contents {
			grid-area: 1 / 2 / 3;
			position: sticky;
			top: 1.5rem;
			max-height: calc(100dvh - 3rem);
			overflow: auto;
			padding: 1.25rem 0;
			background: transparent;
			border-radius: 0;
			border-top: 1px solid var(--workspace-divider);
		}
		.compact-contents {
			display: none;
		}
		.wide-contents {
			display: block;
		}
		.legal-contents ul {
			list-style: none;
			padding-left: 0;
		}
		.legal-contents a {
			min-height: 44px;
			padding: 0.45rem 0;
		}
		.legal-copy :global(section:first-child) {
			margin-top: 0;
		}
	}
</style>
