<script lang="ts">
	import type { Snippet } from 'svelte';
	import { navigating } from '$app/state';
	import { cn } from '#lib/utils.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import ThemeSwitcher from './ThemeSwitcher.svelte';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';

	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import SearchTrigger from '#lib/components/shared/SearchTrigger.svelte';
	import { useWorkspaceNavigation } from '#lib/components/teaching/workspace-navigation.svelte.js';

	let {
		title = 'Mon espace',
		demo = false,
		parentLink,
		class: className,
		context,
		actions
	}: {
		title?: string;
		demo?: boolean;
		parentLink?: { href: string; label: string };
		class?: string;
		context?: Snippet;
		actions?: Snippet;
	} = $props();
	const sidebar = Sidebar.useSidebar();
	const navigation = useWorkspaceNavigation();
	const expanded = $derived(sidebar.isMobile ? sidebar.openMobile : sidebar.open);
	const toggleLabel = $derived(
		sidebar.isMobile
			? expanded
				? 'Fermer la navigation'
				: 'Ouvrir la navigation'
			: expanded
				? 'Réduire la navigation'
				: 'Déployer la navigation'
	);
</script>

<header class={cn('teacher-header', className)}>
	{@render navigationToggle()}
	<div class="header-location">
		{#if parentLink}<Button
				href={parentLink.href}
				aria-label={parentLink.label}
				title={parentLink.label}
				variant="ghost"
				class="header-parent"><ArrowLeftIcon aria-hidden="true" /><span>{parentLink.label}</span></Button
			><span class="crumb-divider" aria-hidden="true">/</span>{/if}
		{#if context}<div class="header-context">{@render context()}</div>{:else}<span class="header-title" {title}
				>{title}</span
			>{/if}
		{#if navigating.to}<span role="status" class="flex shrink-0"
				><Spinner /><span class="sr-only">Chargement de la page…</span></span
			>{/if}
	</div>
	{@render actions?.()}
	<SearchTrigger
		disabled={!navigation.commandsReady}
		label="Rechercher dans Campus"
		onclick={() => (navigation.commandsOpen = true)}
	/>
	{#if demo}<Badge variant="outline">Données fictives</Badge>{/if}
	<ThemeSwitcher />
</header>
{#snippet navigationToggle()}
	<Sidebar.Trigger
		id={context ? 'context-sidebar-toggle' : 'sidebar-toggle'}
		class="nav-toggle"
		aria-label={toggleLabel}
		aria-expanded={expanded}
	/>
{/snippet}

<style>
	.teacher-header {
		position: sticky;
		z-index: 24;
		top: 0;
		display: flex;
		align-items: center;
		gap: 0.45rem;
		min-height: var(--workspace-band-height);
		padding-inline: max(0.5rem, env(safe-area-inset-left)) max(0.75rem, env(safe-area-inset-right));
		background: var(--card);
		border-bottom: 1px solid var(--border);
		container: toolbar / inline-size;
	}
	.header-location {
		display: flex;
		align-items: center;
		min-width: 0;
		flex: 1;
		gap: 0.45rem;
	}
	.header-location :global(.header-parent) {
		min-width: 44px;
		min-height: 44px;
		font-size: 0.81rem;
		padding-inline: 0.4rem;
		color: var(--muted-foreground);
	}
	.crumb-divider {
		color: var(--muted-foreground);
	}
	.header-title {
		font-size: 0.925rem;
		line-height: 1.25rem;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.teacher-header :global(.nav-toggle) {
		min-height: 44px;
		min-width: 44px;
	}
	@container toolbar (max-width:38rem) {
		.header-location :global(.header-parent span),
		.crumb-divider {
			display: none;
		}
		.header-location :global(.header-parent) {
			padding: 0;
		}
	}
	@container toolbar (width < 12rem) {
		.grading-header :global(.nav-toggle) {
			width: max(44px, 1.5rem);
			padding-inline: 0;
		}
	}
	@media (max-height: 32rem) {
		.teacher-header {
			position: static;
		}
	}
	@media (max-width: 47.99rem) {
		.teacher-header {
			padding: env(safe-area-inset-top, 0px) max(0.6rem, env(safe-area-inset-right, 0px)) 0
				max(0.6rem, env(safe-area-inset-left, 0px));
			gap: 0.25rem;
		}
	}
</style>
