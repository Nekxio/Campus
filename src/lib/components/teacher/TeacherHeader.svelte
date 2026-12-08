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
	import SearchIcon from '@lucide/svelte/icons/search';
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
	<span class="toolbar-separator" aria-hidden="true"></span>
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
	<Button
		data-command-trigger
		disabled={!navigation.commandsReady}
		variant="outline"
		class="command-trigger"
		aria-label="Rechercher dans Campus"
		aria-haspopup="dialog"
		aria-keyshortcuts="Meta+K Control+K"
		onclick={() => (navigation.commandsOpen = true)}
	>
		<SearchIcon aria-hidden="true" /><span class="search-label">Rechercher</span><kbd
			class="search-shortcut"
			aria-hidden="true">⌘ K</kbd
		>
	</Button>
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
		padding-inline: clamp(0.65rem, 2.4vw, 2.25rem);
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
	.toolbar-separator {
		width: 1px;
		height: 1.15rem;
		background: var(--border);
		margin-right: 0.25rem;
	}
	.crumb-divider {
		color: var(--muted-foreground);
	}
	.header-title {
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 550;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.teacher-header :global(.nav-toggle) {
		min-height: 44px;
		min-width: 44px;
	}
	.teacher-header :global(.command-trigger) {
		gap: 0.55rem;
		min-height: 2.2rem;
		padding-inline: 0.65rem;
		min-width: 44px;
		color: var(--muted-foreground);
		font-size: 0.8rem;
	}
	.search-shortcut {
		font: 0.68rem var(--font-ui);
		padding: 0.14rem 0.3rem;
		background: var(--muted);
		border-radius: 0.23rem;
	}
	@container toolbar (max-width:38rem) {
		.header-location :global(.header-parent span),
		.crumb-divider,
		.search-label,
		.search-shortcut {
			display: none;
		}
		.teacher-header :global(.command-trigger) {
			min-height: 44px;
			min-width: 44px;
			padding: 0;
			border-color: transparent;
		}
		.header-location :global(.header-parent) {
			padding: 0;
		}
		.toolbar-separator {
			margin: 0;
		}
	}
	@media (max-width: 47.99rem) {
		.teacher-header {
			padding: env(safe-area-inset-top, 0px) max(0.6rem, env(safe-area-inset-right, 0px)) 0
				max(0.6rem, env(safe-area-inset-left, 0px));
			gap: 0.15rem;
		}
	}
	@media (pointer: coarse) {
		.teacher-header :global(.command-trigger) {
			min-height: 44px;
		}
	}
</style>
