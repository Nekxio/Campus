<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';
	import DailyCalendarSync from '#lib/components/calendar/DailyCalendarSync.svelte';
	import TeacherWorkspace from '#lib/components/teaching/TeacherWorkspace.svelte';
	import AccountWorkspace from '#lib/components/teacher/AccountWorkspace.svelte';
	let { data, children }: LayoutProps = $props();
	const active = $derived(
		page.url.pathname.startsWith('/enseignant/compte')
			? 'account'
			: page.url.pathname.startsWith('/enseignant/applications')
				? 'applications'
				: page.url.pathname.startsWith('/enseignant/vue-etudiante')
					? 'student-view'
					: page.url.pathname.startsWith('/enseignant/notation') ||
						  page.url.pathname.startsWith('/enseignant/propositions')
						? 'grading'
						: page.url.pathname.startsWith('/enseignant/quiz')
							? 'quiz'
							: page.url.pathname.startsWith('/enseignant/classes')
								? 'classes'
								: 'modules'
	);
	const annual = $derived(page.route.id === '/enseignant/classes/annees');
	const coursePages: Record<string, string> = {
		atelier: 'Atelier du cours',
		quiz: 'Quiz du cours',
		bareme: 'Barème',
		publication: 'Partage étudiant'
	};
	const coursePage = $derived(
		page.params.moduleId ? (coursePages[page.url.pathname.split('/').at(-1) ?? ''] ?? 'Préparation') : 'Mes cours'
	);
	const accountView = $derived(active === 'account' || active === 'applications' ? active : null);
	const quizRoom = $derived(page.route.id === '/enseignant/quiz/[runId]');
	const boundedCorrection = $derived(
		page.route.id === '/enseignant/notation/[contextId]/[studentId]' || page.route.id === '/enseignant/propositions'
	);
</script>

<svelte:head><meta name="robots" content="noindex" /></svelte:head>
<TeacherWorkspace
	userName={data.user.name}
	{active}
	{boundedCorrection}
	{quizRoom}
	parentLink={annual
		? { href: resolve('/enseignant/classes'), label: 'Mes classes' }
		: page.params.moduleId
			? { href: resolve('/enseignant/modules'), label: 'Mes cours' }
			: undefined}
	title={annual
		? 'Fin d’année'
		: accountView
			? 'Compte'
			: active === 'student-view'
				? 'Liens étudiants'
				: active === 'grading'
					? page.route.id === '/enseignant/propositions'
						? 'Propositions'
						: 'Notation'
					: active === 'quiz'
						? 'Quiz'
						: active === 'classes'
							? 'Classes'
							: coursePage}
>
	{#key data.calendarSession}<DailyCalendarSync session={data.calendarSession} />{/key}
	{#if accountView}
		<AccountWorkspace userName={data.user.name} currentView={accountView}>
			{@render children()}
		</AccountWorkspace>
	{:else}
		{@render children()}
	{/if}
</TeacherWorkspace>
