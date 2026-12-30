<script lang="ts">
	import type { Snippet } from 'svelte';
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import BrandMark from '#lib/components/shared/BrandMark.svelte';
	import ThemeSwitcher from '#lib/components/teacher/ThemeSwitcher.svelte';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	let { children, support, compact = false }: { children: Snippet; support?: Snippet; compact?: boolean } = $props();
</script>

<div class={['application-access', compact && 'compact']}>
	<a href="#application-access-content" class="sr-only focus:not-sr-only">Aller au contenu</a>
	<header>
		<span class="access-brand"><BrandMark />Campus</span><Tooltip.Provider><ThemeSwitcher /></Tooltip.Provider>
	</header>
	<main id="application-access-content" tabindex="-1" class={support && !compact ? 'with-support' : undefined}>
		{#if compact}<div class="access-cover"><TeachingObject kind="course" /></div>{/if}
		<div class="access-content">{@render children()}</div>
		{#if support && !compact}<aside class="access-support">{@render support()}</aside>{/if}
	</main>
</div>

<style>
	.application-access {
		min-height: 100svh;
		display: flex;
		flex-direction: column;
		background: var(--background);
		color: var(--foreground);
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		padding: calc(0.6rem + env(safe-area-inset-top)) max(1.25rem, 4vw, env(safe-area-inset-right)) 0.6rem
			max(1.25rem, 4vw, env(safe-area-inset-left));
		border-bottom: 1px solid var(--border);
		background: var(--card);
	}
	.access-brand {
		display: inline-flex;
		align-items: center;
		gap: 0.55rem;
		font: 630 1.24rem var(--font-display);
		letter-spacing: -0.03em;
	}
	main {
		width: min(calc(100% - 2.5rem), 36rem);
		margin: clamp(1rem, 4svh, 3rem) auto;
		overflow-wrap: anywhere;
		min-width: 0;
	}
	.access-content {
		min-width: 0;
		padding-block: 1.5rem;
	}
	.access-support {
		min-width: 0;
		padding: 1.2rem 0.15rem 0;
	}
	.compact main {
		display: grid;
		width: min(calc(100% - 2rem), 30rem);
		margin-block: auto;
		padding-block: 1.5rem;
	}
	.access-cover {
		display: grid;
		place-items: center;
		background: var(--accent);
		border-radius: var(--radius-panel);
	}
	.access-cover :global(.teaching-object) {
		--object-size: 6rem;
	}
	@media (max-height: 31rem) {
		.compact main {
			display: block;
			padding-block: 0.5rem;
		}
		.compact .access-cover {
			display: none;
		}
		.compact .access-content {
			padding-block: 0.5rem;
		}
	}
	@media (min-width: 48rem) {
		.compact main {
			width: min(calc(100% - 5rem), 60rem);
			grid-template-columns: minmax(22rem, 1.25fr) minmax(0, 1fr);
			gap: clamp(2rem, 6vw, 5rem);
			padding-block-end: 10svh;
		}
		.access-cover {
			grid-area: 1/2;
		}
		.access-cover :global(.teaching-object) {
			--object-size: min(24vw, 18rem);
		}
	}
	@media (min-width: 64rem) {
		main.with-support {
			display: grid;
			width: min(calc(100% - 4.5rem), 63rem);
			grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.8fr);
			align-items: start;
			gap: clamp(2rem, 4vw, 4rem);
		}
		.access-support {
			background: var(--practice);
			color: var(--practice-foreground);
			border-radius: var(--radius-panel);
			padding: 1.75rem;
		}
	}
	@media (max-width: 25rem) {
		main {
			width: calc(100% - 1.5rem);
			margin-top: 1.5rem;
		}
		.access-content {
			padding-block: 1rem;
		}
	}
</style>
