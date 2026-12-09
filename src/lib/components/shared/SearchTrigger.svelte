<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import { Button } from '#lib/components/ui/button/index.js';

	let { label, disabled, onclick }: { label: string; disabled: boolean; onclick: () => void } = $props();
</script>

<Button
	data-command-trigger
	{disabled}
	{onclick}
	variant="outline"
	class="command-trigger"
	aria-label={label}
	aria-haspopup="dialog"
	aria-keyshortcuts="Meta+K Control+K"
>
	<SearchIcon aria-hidden="true" /><span>Rechercher</span><kbd aria-hidden="true">⌘ K</kbd>
</Button>

<style>
	:global(.command-trigger) {
		gap: 0.55rem;
		min-height: 2.2rem;
		padding-inline: 0.65rem;
		min-width: 44px;
		color: var(--muted-foreground);
		font-size: 0.8rem;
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
		}
	}
	@media (pointer: coarse) {
		:global(.command-trigger) {
			min-height: 44px;
		}
	}
</style>
