<script lang="ts">
	import CalendarIcon from '@lucide/svelte/icons/calendar-days';
	import DailyCalendarSync from '#lib/components/calendar/DailyCalendarSync.svelte';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import LessonCalendar from './LessonCalendar.svelte';
	import type { HomeData } from '#lib/teaching/types.js';
	import { formatLessonDate } from '#lib/teaching/calendar.js';
	import TeacherWorkspace from '#lib/components/teaching/TeacherWorkspace.svelte';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Users from '@lucide/svelte/icons/users';
	let { userName, data, calendarSession }: { userName: string; data: HomeData; calendarSession?: string } = $props();
	const scope = $derived(
		new URLSearchParams({
			...(data.nextLesson?.classId ? { classe: data.nextLesson.classId } : {}),
			...(data.nextLesson?.contextId ? { contexte: data.nextLesson.contextId } : {})
		}).toString()
	);
	const courses = $derived(data.modules.filter((module) => !module.paused).slice(0, 5));
	const classes = $derived((data.classes ?? []).slice(0, 5));
	afterNavigate(({ to }) => {
		if (to?.url.hash === '#modules') void goto(resolve('/enseignant/modules'), { replace: true });
	});
</script>

<TeacherWorkspace {userName} active="home" title="Accueil">
	{#if calendarSession}{#key calendarSession}<DailyCalendarSync session={calendarSession} />{/key}{/if}
	<header class="home-heading">
		<div>
			<h1 class="page-title">Mon atelier</h1>
		</div>
		<Button variant="outline" href="/enseignant/modules/nouveau"
			><PlusIcon data-icon="inline-start" />Créer un cours</Button
		>
	</header>
	<div class="home-stage">
		<section class={['next-lesson', { empty: !data.nextLesson }]} aria-label="Prochaine séance">
			{#if data.nextLesson}
				<h2>Prochaine séance</h2>
				<p class="lesson-date">
					<CalendarIcon aria-hidden="true" /><time datetime={data.nextLesson.startsAt}
						>{formatLessonDate(data.nextLesson.startsAt)}</time
					>
				</p>
				<h3>{data.nextLesson.moduleTitle}</h3>
				<p class="lesson-context">
					{data.nextLesson.className}
				</p>
				<p class="lesson-title">{data.nextLesson.title}</p>
				<div class="lesson-actions">
					<Button
						class="feature-action"
						href={`/enseignant/modules/${data.nextLesson.moduleId}/atelier?${scope}${data.nextLesson.id ? '&seance=' + data.nextLesson.id : ''}`}
						>Ouvrir la préparation<ArrowRightIcon data-icon="inline-end" /></Button
					><Button
						variant="ghost"
						class="feature-secondary"
						href={`/enseignant/modules/${data.nextLesson.moduleId}?section=planning&${scope}${data.nextLesson.id ? '#' + data.nextLesson.id + '-title' : ''}`}
						>Voir le planning</Button
					>
				</div>
			{:else}
				<h2>{data.modules.length ? 'Aucune séance à venir' : 'Votre premier cours'}</h2>
				<p class="lesson-title">
					{data.modules.length
						? 'Vos cours et leurs contenus sont disponibles dans l’atelier.'
						: 'Créez un cours pour préparer vos objectifs, vos supports et vos exercices.'}
				</p>
				{#if data.modules.length}
					<div class="lesson-actions">
						<Button class="feature-action" href="/enseignant/modules"
							>Choisir un cours<ArrowRightIcon data-icon="inline-end" /></Button
						>
					</div>
				{/if}
			{/if}
		</section>
		<section class="home-calendar" aria-label="Calendrier des séances">
			<details
				class="calendar-disclosure"
				onfocusin={(event) => {
					// Keep the focused day visible when the layout switches to a disclosure.
					if (event.target !== event.currentTarget.firstElementChild) event.currentTarget.open = true;
				}}
			>
				<summary>Afficher le calendrier du mois</summary>
				<LessonCalendar data={data.calendar} nextLesson={data.nextLesson} />
			</details>
		</section>
	</div>
	<div class="home-directory">
		<section>
			<header>
				<h2 class="section-title">Mes cours</h2>
				<Button href="/enseignant/modules" variant="link">Tous les cours</Button>
			</header>
			<ul>
				{#each courses as item (item.id)}<li>
						<a href={resolve('/enseignant/modules/[moduleId]/atelier', { moduleId: item.id })}
							><BookOpen aria-hidden="true" /><span
								><strong>{item.title}</strong><small
									>{item.classes.map((c) => c.name).join(' · ') || 'Sans classe associée'}</small
								></span
							><ArrowRightIcon aria-hidden="true" /></a
						>
					</li>{:else}<li class="directory-empty">Aucun cours préparé.</li>{/each}
			</ul>
		</section>
		<section>
			<header>
				<h2 class="section-title">Mes classes</h2>
				<Button href="/enseignant/classes" variant="link">Toutes les classes</Button>
			</header>
			<ul>
				{#each classes as item (item.id)}<li>
						<a href={resolve(`/enseignant/classes?classe=${item.id}`)}
							><Users aria-hidden="true" /><span>{item.name}</span><ArrowRightIcon aria-hidden="true" /></a
						>
					</li>{:else}<li class="directory-empty">Aucune classe pour l’année en cours.</li>{/each}
			</ul>
		</section>
	</div>
	{#if data.upcomingDeadlines?.length}
		<section class="home-deadlines">
			<h2 class="section-title">Échéances à venir</h2>
			<ul>
				{#each data.upcomingDeadlines as item (item.id)}<li>
						<a
							href={resolve(
								`/enseignant/modules/[moduleId]/bareme?contexte=${item.contextId}&classe=${item.classId}#echeances`,
								{ moduleId: item.moduleId }
							)}
							><CalendarIcon aria-hidden="true" /><span
								><strong>{item.title}</strong><small>{item.moduleTitle} · {item.className}</small></span
							><time datetime={item.dueAt}>{formatLessonDate(item.dueAt)}</time></a
						>
					</li>{/each}
			</ul>
		</section>
	{/if}
</TeacherWorkspace>

<style>
	.calendar-disclosure summary {
		min-height: 44px;
		padding-block: 0.75rem;
		font-size: 0.875rem;
		font-weight: 600;
	}
	.home-heading {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1.5rem;
	}
	.home-stage {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 21rem;
		margin-top: var(--space-sections);
		margin-bottom: var(--space-sections);
		align-items: stretch;
		background: var(--feature-surface);
		border-radius: var(--radius-xl);
	}
	.next-lesson {
		padding: clamp(1.3rem, 3.2vw, 3.25rem);
		color: var(--feature-ink);
		min-width: 0;
		grid-column: 1;
	}
	.next-lesson h2 {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--feature-secondary);
	}
	.next-lesson h3 {
		font-family: var(--font-reading);
		font-size: clamp(2rem, 3.2vw, 3.4rem);
		line-height: 1.2;
		font-weight: 600;
		letter-spacing: -0.03em;
		margin-top: 1rem;
		max-width: 24ch;
		overflow-wrap: anywhere;
	}
	.next-lesson.empty {
		align-self: start;
	}
	.next-lesson.empty h2 {
		font-size: 1.25rem;
		color: var(--feature-ink);
	}
	.next-lesson.empty .lesson-actions {
		margin-top: var(--space-content);
	}
	.lesson-date {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: 1.5rem;
		color: var(--feature-secondary);
		font-size: 0.875rem;
		font-weight: 600;
	}
	.lesson-date :global(svg) {
		width: var(--icon-size);
		height: var(--icon-size);
	}
	.lesson-context {
		margin-top: 0.75rem;
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	.lesson-title {
		margin-top: 0.5rem;
		color: var(--feature-secondary);
		max-width: 55ch;
		overflow-wrap: anywhere;
	}
	.lesson-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: var(--space-groups);
	}
	.home-calendar {
		grid-column: 2;
		grid-row: 1;
		padding: 1.5rem;
		background: var(--card);
		border-radius: 0 var(--radius-xl) var(--radius-xl) 0;
		min-width: 0;
	}
	@media (max-width: 79.99rem) {
		.home-stage {
			grid-template-columns: minmax(0, 1fr) 18rem;
		}
		.next-lesson h3 {
			font-size: 1.75rem;
		}
		.home-calendar {
			padding: 1rem;
		}
	}
	@supports selector(details::details-content) {
		@media (width > 55rem) {
			.calendar-disclosure::details-content {
				content-visibility: visible;
			}
			.calendar-disclosure summary {
				display: none;
			}
		}
	}
	@media (max-width: 55rem) {
		.home-stage {
			grid-template-columns: 1fr;
			background: transparent;
		}
		.next-lesson {
			background: var(--feature-surface);
			border-radius: var(--radius-xl);
		}
		.home-calendar {
			grid-column: 1;
			grid-row: auto;
			margin-top: 1rem;
			padding: 0;
			background: transparent;
		}
		.home-heading {
			align-items: start;
			flex-direction: column;
		}
	}
	.next-lesson :global(.feature-action) {
		background: var(--feature-action);
		color: var(--feature-action-text);
	}
	.next-lesson :global(.feature-secondary) {
		color: var(--feature-ink);
		text-decoration: underline;
		text-underline-offset: 0.25rem;
	}
	.next-lesson :global(.feature-secondary:hover) {
		background: var(--feature-action);
		color: var(--feature-action-text);
	}
	.next-lesson :global(a:focus-visible) {
		outline: 3px solid var(--feature-ink);
		outline-offset: 3px;
	}
	.home-directory {
		display: grid;
		grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
		gap: clamp(1.5rem, 4vw, 4rem);
	}
	.home-directory header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.home-directory ul,
	.home-deadlines ul {
		margin-top: 0.5rem;
	}
	.home-directory li,
	.home-deadlines li {
		border-top: 1px solid var(--border);
	}
	.home-directory li a,
	.home-deadlines a {
		display: flex;
		min-height: 3rem;
		padding: 0.65rem 0.15rem;
		gap: 0.8rem;
		align-items: center;
		overflow-wrap: anywhere;
	}
	.home-directory li a:hover,
	.home-deadlines a:hover {
		color: var(--primary);
	}
	.home-directory li a span,
	.home-deadlines a span {
		flex: 1;
		min-width: 0;
	}
	.home-directory :global(svg),
	.home-deadlines :global(svg) {
		width: 1rem;
		color: var(--primary);
		flex-shrink: 0;
	}
	.home-directory strong,
	.home-directory small,
	.home-deadlines strong,
	.home-deadlines small {
		display: block;
	}
	.home-directory strong,
	.home-deadlines strong {
		font-weight: 550;
	}
	.home-directory small,
	.home-deadlines small,
	.directory-empty,
	.home-deadlines time {
		color: var(--muted-foreground);
		font-size: 0.82rem;
	}
	.directory-empty {
		padding: 0.7rem 0;
	}
	.home-deadlines {
		margin-top: var(--space-sections);
	}
	@media (max-width: 50rem) {
		.home-directory {
			grid-template-columns: 1fr;
		}
		.home-deadlines a {
			flex-wrap: wrap;
		}
		.home-deadlines time {
			flex-basis: 100%;
			padding-left: 1.8rem;
		}
	}
</style>
