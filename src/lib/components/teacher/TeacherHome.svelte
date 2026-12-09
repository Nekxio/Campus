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
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import BookOpen from '@lucide/svelte/icons/book-open';

	let { userName, data, calendarSession }: { userName: string; data: HomeData; calendarSession?: string } = $props();
	const scope = $derived(
		new URLSearchParams({
			...(data.nextLesson?.classId ? { classe: data.nextLesson.classId } : {}),
			...(data.nextLesson?.contextId ? { contexte: data.nextLesson.contextId } : {})
		}).toString()
	);
	const parisDate = new Intl.DateTimeFormat('fr-FR', {
		timeZone: 'Europe/Paris',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		weekday: 'long'
	});
	const dayParts = $derived(parisDate.formatToParts(data.nextLesson ? new Date(data.nextLesson.startsAt) : new Date()));
	const dayPart = (type: Intl.DateTimeFormatPartTypes) => dayParts.find((part) => part.type === type)?.value;
	const courses = $derived(data.modules.filter((module) => !module.paused).slice(0, 5));
	const classes = $derived((data.classes ?? []).slice(0, 5));
	afterNavigate(({ to }) => {
		if (to?.url.hash === '#modules') void goto(resolve('/enseignant/modules'), { replace: true });
	});
</script>

<TeacherWorkspace {userName} active="home" title="Accueil">
	{#if calendarSession}{#key calendarSession}<DailyCalendarSync session={calendarSession} />{/key}{/if}
	<header class="home-heading">
		<h1 class="page-title">Mon atelier</h1>
		<Button href={resolve('/enseignant/modules/nouveau')} variant="outline"
			><PlusIcon data-icon="inline-start" />Créer un cours</Button
		>
	</header>
	<div class="home-layout">
		<section class="next-lesson" aria-label="Prochaine séance">
			{#if data.nextLesson}
				<div class="lesson-overview">
					<span class="lesson-stamp" aria-hidden="true"
						><span>{dayPart('month')}</span><strong>{dayPart('day')}</strong></span
					>
					<div>
						<h2>Prochaine séance</h2>
						<p class="lesson-date">
							<time datetime={data.nextLesson.startsAt}>{formatLessonDate(data.nextLesson.startsAt)}</time>
						</p>
					</div>
				</div>
				<h3>{data.nextLesson.moduleTitle}</h3>
				<p class="lesson-class">
					<span>{data.nextLesson.className}</span><span aria-hidden="true"> · </span><span>{data.nextLesson.title}</span
					>
				</p>
				<div class="lesson-actions">
					<Button
						href={`/enseignant/modules/${data.nextLesson.moduleId}/atelier?${scope}${data.nextLesson.id ? '&seance=' + data.nextLesson.id : ''}`}
						>Ouvrir la préparation<ArrowRightIcon data-icon="inline-end" /></Button
					><Button
						variant="ghost"
						href={`/enseignant/modules/${data.nextLesson.moduleId}?section=planning&${scope}${data.nextLesson.id ? '#' + data.nextLesson.id + '-title' : ''}`}
						>Voir le planning</Button
					>
				</div>
			{:else}
				<div class="empty-lesson">
					<TeachingObject kind="course" size="large" />
					<div>
						<h2>{data.modules.length ? 'Aucune séance à venir' : 'Votre premier cours'}</h2>
						<p>
							{data.modules.length
								? 'Vous pouvez reprendre la préparation d’un cours.'
								: 'Créez un cours pour préparer vos objectifs, vos supports et vos exercices.'}
						</p>
						{#if data.modules.length}<Button variant="link" href={resolve('/enseignant/modules')}
								>Choisir un cours<ArrowRightIcon data-icon="inline-end" /></Button
							>{/if}
					</div>
				</div>
			{/if}
		</section>
		<section class="home-calendar" aria-label="Calendrier des séances">
			<details
				class="calendar-disclosure"
				onfocusin={(event) => {
					if (event.target !== event.currentTarget.firstElementChild) event.currentTarget.open = true;
				}}
			>
				<summary>Afficher le calendrier du mois</summary><LessonCalendar
					data={data.calendar}
					nextLesson={data.nextLesson}
				/>
			</details>
		</section>
		<section class="home-courses">
			<header class="index-heading">
				<h2>Mes cours</h2>
				<Button href={resolve('/enseignant/modules')} variant="link"
					>Tous les cours<ArrowRightIcon aria-hidden="true" /></Button
				>
			</header>
			<ul>
				{#each courses as item (item.id)}<li>
						<a href={resolve('/enseignant/modules/[moduleId]/atelier', { moduleId: item.id })}
							><span class="course-symbol"><BookOpen aria-hidden="true" /></span><span class="item-info"
								><strong>{item.title}</strong><small
									>{item.classes.map((c) => c.name).join(' · ') || 'Sans classe associée'}</small
								></span
							><ArrowRightIcon aria-hidden="true" /></a
						>
					</li>{:else}<li class="index-empty">Aucun cours préparé.</li>{/each}
			</ul>
		</section>
		<section class="home-classes">
			<header class="index-heading">
				<h2>Mes classes</h2>
				<Button href={resolve('/enseignant/classes')} variant="link"
					>Toutes les classes<ArrowRightIcon aria-hidden="true" /></Button
				>
			</header>
			<ul>
				{#each classes as item (item.id)}<li>
						<a href={resolve(`/enseignant/classes?classe=${item.id}`)}
							><TeachingObject kind="class" size="small" /><span class="item-info"><strong>{item.name}</strong></span
							><ArrowRightIcon aria-hidden="true" /></a
						>
					</li>{:else}<li class="index-empty">Aucune classe pour l’année en cours.</li>{/each}
			</ul>
		</section>
		{#if data.upcomingDeadlines?.length}
			<section class="home-deadlines">
				<header class="index-heading"><h2>Échéances à venir</h2></header>
				<ul>
					{#each data.upcomingDeadlines as item (item.id)}<li>
							<a
								href={resolve(
									`/enseignant/modules/[moduleId]/bareme?contexte=${item.contextId}&classe=${item.classId}#echeances`,
									{ moduleId: item.moduleId }
								)}
								><CalendarIcon aria-hidden="true" /><span class="item-info"
									><strong>{item.title}</strong><small>{item.moduleTitle} · {item.className}</small></span
								><time datetime={item.dueAt}>{formatLessonDate(item.dueAt)}</time></a
							>
						</li>{/each}
				</ul>
			</section>
		{/if}
	</div>
</TeacherWorkspace>

<style>
	.home-heading {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		margin-bottom: clamp(1.25rem, 2.4vw, 2.35rem);
	}
	.home-layout {
		display: grid;
		grid-template-columns: minmax(0, 1.8fr) minmax(15rem, 0.86fr);
		grid-template-areas: 'lesson calendar' 'courses calendar' 'courses classes' 'deadlines classes';
		gap: 1.55rem clamp(1.4rem, 3vw, 3rem);
		align-items: start;
	}
	.next-lesson {
		grid-area: lesson;
		min-width: 0;
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius-panel);
		padding: clamp(1rem, 2.35vw, 2.4rem);
	}
	.lesson-overview,
	.empty-lesson,
	.lesson-actions {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
	.empty-lesson > div {
		min-width: 0;
	}
	.lesson-stamp {
		display: grid;
		align-content: center;
		justify-items: center;
		min-width: 3.2rem;
		min-height: 3.3rem;
		padding-right: 0.8rem;
		border-inline-end: 1px solid var(--border);
	}
	.lesson-stamp span {
		font-size: 0.7rem;
		font-weight: 650;
		color: var(--primary);
		text-transform: uppercase;
	}
	.lesson-stamp strong {
		font: 600 1.65rem/1.05 var(--font-display);
	}
	.next-lesson h2 {
		font: 600 1rem/1.3 var(--font-display);
		letter-spacing: -0.02em;
	}
	.next-lesson h3,
	.empty-lesson h2 {
		font: 580 clamp(1.4rem, 2.6vw, 2.5rem)/1.13 var(--font-display);
		letter-spacing: -0.035em;
		overflow-wrap: anywhere;
	}
	.next-lesson h3 {
		margin: 0.85rem 0 0.45rem;
	}
	.next-lesson p {
		max-width: 60ch;
		color: var(--muted-foreground);
		font-size: 0.9rem;
		overflow-wrap: anywhere;
	}
	.empty-lesson p {
		margin-block: 0.45rem;
	}
	.empty-lesson :global(a) {
		padding-inline: 0;
		color: var(--primary);
	}
	.lesson-actions {
		margin-top: 1.1rem;
		flex-wrap: wrap;
		gap: 0.45rem;
	}
	.home-calendar {
		grid-area: calendar;
		min-width: 0;
		padding: 1rem clamp(0.8rem, 1.4vw, 1.55rem);
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius-panel);
	}
	.calendar-disclosure summary {
		min-height: 44px;
		padding-block: 0.65rem;
		cursor: pointer;
		font-weight: 600;
	}
	@supports selector(details::details-content) {
		@media (min-width: 64rem) {
			.calendar-disclosure::details-content {
				content-visibility: visible;
			}
			.calendar-disclosure summary {
				display: none;
			}
		}
	}
	.home-courses {
		grid-area: courses;
	}
	.home-classes {
		grid-area: classes;
	}
	.home-deadlines {
		grid-area: deadlines;
	}
	.index-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.65rem;
		flex-wrap: wrap;
		margin-bottom: 0.3rem;
	}
	.index-heading h2 {
		font: 620 clamp(1.2rem, 1.7vw, 1.45rem)/1.25 var(--font-display);
		letter-spacing: -0.026em;
	}
	.index-heading :global(a) {
		padding-inline: 0;
		color: var(--muted-foreground);
		font-size: 0.8rem;
	}
	.index-heading :global(svg),
	.home-layout li :global(svg) {
		width: 1rem;
		height: 1rem;
		flex: none;
	}
	.home-layout li + li {
		border-top: 1px solid var(--border);
	}
	.home-layout li a {
		display: flex;
		align-items: center;
		min-height: 3.3rem;
		gap: 0.75rem;
		padding: 0.65rem 0.15rem;
		overflow-wrap: anywhere;
	}
	.home-layout li a:hover {
		color: var(--primary);
	}
	.item-info {
		flex: 1;
		min-width: 0;
	}
	.item-info strong,
	.item-info small {
		display: block;
	}
	.item-info strong {
		font-weight: 550;
		font-size: 0.95rem;
	}
	.item-info small,
	.index-empty,
	.home-deadlines time {
		color: var(--muted-foreground);
		font-size: 0.8rem;
	}
	.index-empty {
		padding-block: 0.8rem;
	}
	.course-symbol {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.1rem;
		height: 2.1rem;
		background: var(--muted);
		border-radius: 0.45rem;
		color: var(--muted-foreground);
	}
	@media (max-width: 63.99rem) {
		.home-layout {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'lesson' 'calendar' 'courses' 'classes';
			gap: 1.3rem;
		}
		.home-layout:has(> .home-deadlines) {
			grid-template-areas: 'lesson' 'calendar' 'deadlines' 'courses' 'classes';
		}
		.home-calendar {
			padding: 0.1rem 1rem;
		}
		.calendar-disclosure :global(.lesson-calendar) {
			max-width: 25rem;
		}
	}
	@media (max-width: 35rem) {
		.empty-lesson {
			gap: 0.65rem;
		}
		.empty-lesson :global(.teaching-object) {
			width: 4rem;
		}
		.home-deadlines li a {
			flex-wrap: wrap;
		}
		.home-deadlines time {
			flex-basis: 100%;
		}
		.home-heading :global(a) {
			font-size: 0.8rem;
		}
	}
</style>
