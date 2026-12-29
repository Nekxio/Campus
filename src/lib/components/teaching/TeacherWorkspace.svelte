<script lang="ts">
	import type { Snippet } from 'svelte';
	import { tick } from 'svelte';
	import { page } from '$app/state';

	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import TeacherNavigation from '#lib/components/teacher/TeacherNavigation.svelte';
	import TeacherHeader from '#lib/components/teacher/TeacherHeader.svelte';
	import WorkspaceCommands from '#lib/components/teacher/WorkspaceCommands.svelte';
	import { useWorkspaceNavigation } from './workspace-navigation.svelte.js';
	let {
		userName,
		active = 'home',
		title = 'Mon espace',
		boundedCorrection = false,
		quizRoom = false,
		parentLink,
		children
	}: {
		userName: string;
		active?: 'home' | 'classes' | 'modules' | 'quiz' | 'grading' | 'student-view' | 'applications' | 'account';
		title?: string;
		boundedCorrection?: boolean;
		quizRoom?: boolean;
		parentLink?: { href: string; label: string };
		children: Snippet;
	} = $props();
	const navigation = useWorkspaceNavigation();
	const gradingGrid = $derived(page.route.id === '/enseignant/notation');
	const responsive = $derived(active === 'home' || gradingGrid);
	let widthInRem = $state(Infinity);
	// Only manual toggles update the shared preference and the provider's cookie.
	let sidebarOpen = $derived(widthInRem < 42 ? false : navigation.sidebarOpen);
	function trackSpace(node: HTMLElement) {
		const observer = new ResizeObserver(() => {
			const root = document.documentElement;
			widthInRem = root.clientWidth / parseFloat(getComputedStyle(root).fontSize);
		});
		observer.observe(node);
		return () => observer.disconnect();
	}
	const restoreSidebarFocus = async (open: boolean) => {
		navigation.sidebarOpen = open;
		if (open) return;
		const current = document.activeElement;
		if (
			document.querySelector('[data-slot="sidebar-container"]')?.contains(current) ||
			document.getElementById('sidebar-account-menu')?.contains(current)
		) {
			await tick();
			Array.from(document.querySelectorAll<HTMLElement>('[data-sidebar="trigger"]'))
				.find((trigger) => trigger.getClientRects().length > 0)
				?.focus();
		}
	};
</script>

<a href="#workspace-content" class="skip-link">Aller au contenu principal</a>
<Sidebar.Provider
	bind:open={sidebarOpen}
	class="min-h-dvh"
	style="--sidebar-width: 14.5rem; --sidebar-width-icon: 3.5rem"
	onOpenChange={restoreSidebarFocus}
>
	<TeacherNavigation {userName} {active} />
	<WorkspaceCommands />
	<Sidebar.Inset element="div" class="min-w-0">
		<TeacherHeader {title} {parentLink} class={gradingGrid ? 'grading-header' : undefined} />
		<main
			id="workspace-content"
			data-bounded-correction={boundedCorrection}
			data-quiz-room={quizRoom}
			tabindex="-1"
			class={['workspace-body', { responsive }]}
			{@attach trackSpace}
		>
			{@render children()}
		</main>
	</Sidebar.Inset>
</Sidebar.Provider>

<style>
	.workspace-body {
		width: 100%;
		min-width: 0;
		max-width: 95rem;
		margin-inline: auto;
		padding: clamp(1.5rem, 2.25vw, 2.5rem) clamp(1.25rem, 3.4vw, 4.25rem) 3rem;
	}
	.workspace-body.responsive {
		container: workspace / inline-size;
	}
	.workspace-body[data-bounded-correction='true'] {
		padding: 1rem clamp(0.75rem, 1.8vw, 2rem) 0;
	}
	.workspace-body[data-quiz-room='true'] {
		padding-block: 0;
	}
	:global(html:has(.teacher-header)) {
		scroll-padding-block-start: calc(var(--workspace-band-height) + 0.75rem);
	}
	@media (max-width: 47.99rem) {
		.workspace-body {
			padding: 1.4rem max(1rem, env(safe-area-inset-right)) 2rem max(1rem, env(safe-area-inset-left));
		}
		.workspace-body[data-bounded-correction='true'] {
			padding: 0.75rem 0.7rem 0;
		}
	}
</style>
