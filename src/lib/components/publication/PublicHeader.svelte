<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';
	import BrandMark from '#lib/components/shared/BrandMark.svelte';
	import ThemeSwitcher from '#lib/components/teacher/ThemeSwitcher.svelte';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	let {
		className = null,
		academicYear = null,
		mainId = 'cours',
		showSkipLink = true,
		homeLink = false,
		actions
	}: {
		className?: string | null;
		academicYear?: string | null;
		mainId?: string;
		showSkipLink?: boolean;
		homeLink?: boolean;
		actions?: Snippet;
	} = $props();
</script>

{#if showSkipLink}<a
		href={`#${mainId}`}
		class="fixed top-3 left-3 z-50 -translate-y-24 rounded-control bg-background px-4 py-3 text-sm font-medium focus:translate-y-0 focus-visible:ring-3 focus-visible:ring-ring"
		>Aller au contenu</a
	>{/if}
<header class="public-header">
	<div class="header-inner">
		{#if homeLink}
			<a class="inline-flex items-center gap-2 campus-wordmark" href={resolve('/')}><BrandMark />Campus</a>
		{:else}
			<span class="inline-flex items-center gap-2 campus-wordmark"><BrandMark />Campus</span>
		{/if}
		{#if className}
			<p class="public-context min-w-0 text-sm text-muted-foreground">
				<span>{className}</span>{#if academicYear}
					<span class="context-year">· {academicYear}</span>{/if}
			</p>
		{/if}
		<div class="ml-auto flex shrink-0 items-center gap-1">
			{@render actions?.()}
			<Tooltip.Provider><ThemeSwitcher /></Tooltip.Provider>
		</div>
	</div>
</header>

<style>
	.public-header {
		color: var(--foreground);
		background: var(--card);
		border-bottom: 1px solid var(--border);
		--gutter: clamp(min(1.15rem, 5vw), 4vw, 4rem);
		padding: calc(0.45rem + env(safe-area-inset-top, 0px)) max(var(--gutter), env(safe-area-inset-right)) 0.45rem
			max(var(--gutter), env(safe-area-inset-left));
	}
	.header-inner {
		container: toolbar / inline-size;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		width: min(100%, 76rem);
		margin-inline: auto;
		min-height: 3rem;
		gap: 0.25rem min(3vw, 2.5rem);
	}
	.campus-wordmark {
		display: inline-flex;
		align-items: center;
		font: 670 1.25rem/1 var(--font-display);
		color: inherit;
		letter-spacing: -0.035em;
	}
	.public-context {
		color: var(--muted-foreground);
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 0 0.45rem;
		font-size: 0.83rem;
		overflow-wrap: anywhere;
		line-height: 1.35;
	}
	.header-inner :global(.theme-switcher button) {
		color: inherit;
	}
	.header-inner :global(.theme-switcher button:hover) {
		color: var(--foreground);
		background: var(--card);
	}
	.context-year {
		white-space: nowrap;
	}
	.campus-wordmark:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 3px;
	}
	@container toolbar (width < 32rem) {
		.public-context {
			order: 1;
			flex-basis: 100%;
		}
	}
	@container toolbar (width < 22rem) {
		.campus-wordmark {
			font-size: 1.2rem;
		}
		.public-context {
			font-size: 0.75rem;
		}
	}
	@container toolbar (width < 16rem) {
		.campus-wordmark {
			font-size: 1rem;
			gap: 0.25rem;
		}
		.campus-wordmark :global(img) {
			width: 1.35rem;
			height: 1.35rem;
		}
		.header-inner :global(.theme-switcher button) {
			min-width: 44px;
			width: max(44px, 1.5rem);
			padding: 0;
		}
	}
</style>
