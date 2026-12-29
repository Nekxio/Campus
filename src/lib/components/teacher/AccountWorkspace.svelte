<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import UserRoundIcon from '@lucide/svelte/icons/user-round';
	import BlocksIcon from '@lucide/svelte/icons/blocks';

	let { currentView, children }: { currentView: 'account' | 'applications'; children: Snippet } = $props();
</script>

<div class="account-workspace page-sections">
	<header>
		{#if currentView === 'account'}
			<h1 class="page-title">Compte</h1>
		{:else}
			<h1 id="applications-heading" class="page-title" tabindex="-1">Applications connectées</h1>
		{/if}
		<nav aria-label="Sections du compte">
			<Button
				variant="ghost"
				href={resolve('/enseignant/compte')}
				aria-current={currentView === 'account' ? 'page' : undefined}
			>
				<UserRoundIcon aria-hidden="true" />Informations et accès
			</Button>
			<Button
				variant="ghost"
				href={resolve('/enseignant/applications')}
				aria-current={currentView === 'applications' ? 'page' : undefined}
			>
				<BlocksIcon aria-hidden="true" />Applications connectées
			</Button>
		</nav>
	</header>
	{@render children()}
</div>

<style>
	.account-workspace {
		max-width: 72rem;
		container: account / inline-size;
		gap: 1.25rem;
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}
	nav {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.25rem;
		border-radius: var(--radius-panel);
		background: var(--muted);
		padding: 0.25rem;
	}
	nav :global(a) {
		color: var(--muted-foreground);
		line-height: 1.3;
		text-align: center;
		text-wrap: balance;
	}
	nav :global(a[aria-current='page']) {
		background: var(--card);
		border-color: var(--border);
		font-weight: 600;
		color: var(--primary);
	}
	@media (max-height: 31rem) {
		.account-workspace {
			gap: 0.75rem;
		}
		h1 {
			font-size: 1.75rem;
		}
		nav :global(svg) {
			display: none;
		}
	}
	@container account (max-width: 32rem) {
		nav {
			width: 100%;
		}
		nav :global(a) {
			padding-inline: 0.25rem;
		}
		nav :global(svg) {
			display: none;
		}
	}
	@container account (max-width: 17rem) {
		nav {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
