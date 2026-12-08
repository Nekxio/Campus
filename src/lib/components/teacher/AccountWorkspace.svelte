<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';

	let {
		userName,
		currentView,
		children
	}: {
		userName: string;
		currentView: 'account' | 'applications';
		children: Snippet;
	} = $props();
</script>

<div class="account-workspace page-sections">
	<header>
		<h1 class="page-title">Compte</h1>
		<p class="account-name">{userName}</p>
	</header>
	<div class="account-columns">
		<nav class="account-navigation" aria-label="Sections du compte">
			<div class="account-links">
				<Button
					variant="ghost"
					href={resolve('/enseignant/compte')}
					aria-current={currentView === 'account' ? 'page' : undefined}
				>
					Informations et accès
				</Button>
				<Button
					variant="ghost"
					href={resolve('/enseignant/applications')}
					aria-current={currentView === 'applications' ? 'page' : undefined}
				>
					Applications connectées
				</Button>
			</div>
		</nav>
		<div class="account-content">
			{@render children()}
		</div>
	</div>
</div>

<style>
	.account-workspace {
		max-width: 78rem;
	}
	.account-workspace header {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		flex-wrap: wrap;
	}
	.account-name {
		font: 0.87rem var(--font-ui);
		color: var(--muted-foreground);
		overflow-wrap: anywhere;
	}
	.account-columns,
	.account-content {
		min-width: 0;
	}
	.account-navigation {
		border-bottom: 1px solid var(--border);
		margin-bottom: 1.5rem;
	}
	.account-links {
		display: flex;
		align-items: end;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.account-links :global(a) {
		min-height: 44px;
		padding: 0.5rem 0.1rem;
		border-radius: 0;
		color: var(--muted-foreground);
		font-size: 0.865rem;
		white-space: normal;
		text-align: start;
	}
	.account-links :global(a[aria-current='page']) {
		font-weight: 620;
		color: var(--foreground);
		box-shadow: inset 0 -2px var(--primary);
	}
	.account-links :global(a:hover) {
		background: transparent;
		color: var(--primary);
	}
	@media (max-width: 30rem) {
		.account-links {
			gap: 0.65rem;
		}
	}
</style>
