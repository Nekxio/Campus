<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import { onMount } from 'svelte';
	import { navigating } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';

	let { label, disabled, onclick }: { label: string; disabled: boolean; onclick: () => void } = $props();
	let shortcut = $state('Ctrl K');
	onMount(() => {
		if (/Mac|iPhone|iPad|iPod/.test(navigator.platform)) shortcut = '⌘ K';
	});
</script>

<Button
	data-command-trigger
	disabled={disabled || !!navigating.to}
	{onclick}
	variant="outline"
	class="command-trigger"
	aria-label={label}
	aria-haspopup="dialog"
	aria-keyshortcuts="Meta+K Control+K"
>
	<SearchIcon aria-hidden="true" /><span>Rechercher</span><kbd aria-hidden="true">{shortcut}</kbd>
</Button>

<style>
	:global(.command-trigger) {
		gap: 0.65rem;
		min-height: 44px;
		padding-inline: 0.65rem;
		min-width: 44px;
		color: var(--muted-foreground);
		font-size: 0.85rem;
	}
	@container toolbar (width > 46rem) {
		:global(.command-trigger) {
			width: min(27cqw, 20rem);
			justify-content: flex-start;
		}
		kbd {
			margin-inline-start: auto;
		}
	}
	kbd {
		font: 0.68rem var(--font-ui);
		padding: 0.14rem 0.3rem;
		background: var(--muted);
		border-radius: 0.23rem;
	}
	@container toolbar (max-width: 38rem) {
		span,
		kbd {
			display: none;
		}
		:global(.command-trigger) {
			min-height: 44px;
			padding: 0;
			border-color: transparent;
			background: transparent;
		}
	}
	@media (pointer: coarse) {
		:global(.command-trigger) {
			min-height: 44px;
		}
	}
</style>
