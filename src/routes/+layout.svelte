<script lang="ts">
	import './layout.css';
	import { asset } from '$app/paths';
	import { ModeWatcher } from 'mode-watcher';
	import ActionToaster from '#lib/components/ActionToaster.svelte';
	import { initializeWorkspaceNavigation } from '#lib/components/teaching/workspace-navigation.svelte.js';
	import favicon from '#lib/assets/favicon.svg?no-inline';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	initializeWorkspaceNavigation();
</script>

<svelte:head>
	<link rel="icon" href={asset('favicon.ico')} sizes="16x16 32x32 48x48" />
	<link rel="icon" type="image/png" href={asset('icons/campus-32.png')} sizes="32x32" />
	<link rel="icon" type="image/svg+xml" href={favicon} sizes="any" />
	<link rel="apple-touch-icon" href={asset('icons/campus-180.png')} sizes="180x180" />
	<meta name="color-scheme" content="light dark" />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Campus" />
	<meta property="og:locale" content="fr_FR" />
</svelte:head>

<ModeWatcher disableHeadScriptInjection />
<ActionToaster />
{@render children()}
