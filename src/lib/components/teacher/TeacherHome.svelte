<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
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
	const taskLabels = {
		correction: 'Corrections à terminer',
		proposal: 'Propositions à examiner',
		retake: 'Passages à organiser',
		check: 'Notes à vérifier après échéance'
	};
	const sections = $derived(
		Object.entries(taskLabels).flatMap(([kind, label]) => {
			const items = data.tasks?.filter((task) => task.kind === kind) ?? [];
			return items.length ? [{ kind, label, items, count: items.reduce((sum, item) => sum + item.count, 0) }] : [];
		})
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
		<h1 class="page-title">Mon atelier</h1>
		<Button href={resolve('/enseignant/modules/nouveau')}><PlusIcon data-icon="inline-start" />Créer un cours</Button>
	</header>
	<div class="home-layout">
		<div class="agenda">
			<section class="next-lesson" aria-label={data.inProgress ? 'Séance en cours' : 'Prochaine séance'}>
				{#if data.nextLesson}
					<div class="lesson-overview">
						<span class="lesson-stamp" aria-hidden="true"
							><span>{dayPart('month')}</span><strong>{dayPart('day')}</strong></span
						>
						<div>
							<h2>{data.inProgress ? 'Séance en cours' : 'Prochaine séance'}</h2>
							<p class="lesson-date">
								<time datetime={data.nextLesson.startsAt}>{formatLessonDate(data.nextLesson.startsAt)}</time>
							</p>
						</div>
					</div>
					<h3>{data.nextLesson.moduleTitle}</h3>
					<p class="lesson-class">
						<span>{data.nextLesson.className}</span> <span aria-hidden="true">·</span>
						<span>{data.nextLesson.title}</span>
					</p>
					<div class="lesson-actions">
						<Button
							href={`/enseignant/modules/${data.nextLesson.moduleId}/atelier?${scope}&rubrique=supports${data.nextLesson.id ? '&seance=' + data.nextLesson.id : ''}`}
							>Ouvrir les contenus<ArrowRightIcon data-icon="inline-end" /></Button
						><Button
							variant="ghost"
							href={`/enseignant/modules/${data.nextLesson.moduleId}?section=planning&${scope}${data.nextLesson.id ? '#' + data.nextLesson.id + '-title' : ''}`}
							>Voir le planning</Button
						>
					</div>
				{:else}
					<div class="empty-lesson">
						<div>
							<h2>{data.modules.length ? 'Aucune séance à venir' : 'Votre premier cours'}</h2>
							{#if data.modules.length}<Button variant="link" href={resolve('/enseignant/modules')}
									>Choisir un cours<ArrowRightIcon data-icon="inline-end" /></Button
								>{/if}
						</div>
						<TeachingObject kind="course" size="large" />
					</div>
				{/if}
			</section>
			{#if sections.length}
				<section aria-labelledby="home-tasks" data-sveltekit-preload-data="off">
					<header class="index-heading">
						<h2 id="home-tasks">À traiter</h2>
						<Button variant="link" href={resolve('/enseignant/notation')}
							>Notation<ArrowRightIcon aria-hidden="true" /></Button
						>
					</header>
					{#each sections as section (section.kind)}
						<details class="task-group border-b last:border-b-0">
							<summary class="min-h-12 cursor-pointer py-3 font-medium">
								<span class="float-right ml-3 font-semibold tabular-nums">{section.count}</span>{section.label}
							</summary>
							{#if section.kind === 'check'}<p class="text-sm text-muted-foreground">
									Ces évaluations comportent des notes à renseigner. Vérifiez les dépôts sur la plateforme de remise.
								</p>{/if}
							<ul class="pl-4">
								{#each section.items as item (item.href)}
									<li>
										<a href={item.href as ResolvedPathname}>
											<span class="item-info"
												><strong>{item.title}</strong><small
													>{item.moduleTitle} · {item.className}{item.year ? ' · ' + item.year : ''}</small
												></span
											>
											<span class="tabular-nums">{item.count}</span>
											<ArrowRightIcon aria-hidden="true" />
										</a>
									</li>
								{/each}
							</ul>
						</details>
					{/each}
				</section>
			{/if}
			{#if data.upcomingDeadlines?.length}
				<section class="home-deadlines">
					<header class="index-heading"><h2>Échéances à venir</h2></header>
					<ul>
						{#each data.upcomingDeadlines as item (item.id)}<li>
								<a
									href={resolve(
										`/enseignant/modules/[moduleId]/bareme?contexte=${item.contextId}&classe=${item.classId}#${item.assessmentId ? 'deadline-' + item.contextId + '-' + item.assessmentId + '-due' : 'echeances'}`,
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
		</div>
		<div class="reference">
			<section class="home-calendar" aria-label="Calendrier des séances">
				<details
					class="calendar-disclosure"
					onfocusin={(event) => {
						if (event.target !== event.currentTarget.firstElementChild) event.currentTarget.open = true;
					}}
				>
					<summary>Calendrier du mois</summary><LessonCalendar data={data.calendar} nextLesson={data.nextLesson} />
				</details>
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
		</div>
	</div>
</TeacherWorkspace>

<style>
	.home-heading {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		margin-bottom: var(--space-sections);
	}
	.home-layout {
		display: grid;
		grid-template-columns: minmax(0, 1.7fr) minmax(21.5rem, 1fr);
		gap: clamp(1.5rem, 3.5vw, 4rem);
		align-items: start;
	}
	.agenda,
	.reference {
		display: grid;
		gap: var(--space-sections);
		min-width: 0;
	}
	.next-lesson {
		min-width: 0;
		background: var(--accent);
		border-radius: var(--radius-panel);
		padding: clamp(1.125rem, 2.5cqw, 2rem);
	}
	.lesson-overview,
	.empty-lesson,
	.lesson-actions {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
	.empty-lesson {
		justify-content: space-between;
	}
	.empty-lesson :global(.teaching-object) {
		width: clamp(5rem, 12cqw, 9.5rem);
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
		padding: 0.5rem 0.75rem;
		background: var(--card);
		border-radius: var(--radius);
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
		font: 640 clamp(1.35rem, 2.6cqw, 2rem)/1.07 var(--font-display);
		letter-spacing: -0.035em;
		overflow-wrap: anywhere;
	}
	.next-lesson h3 {
		margin: 0.85rem 0 0.45rem;
	}
	.next-lesson p {
		max-width: 60ch;
		color: var(--foreground);
		font-size: 0.9rem;
		overflow-wrap: anywhere;
	}
	.empty-lesson :global(a) {
		padding-inline: 0;
		color: var(--accent-foreground);
		font-weight: 650;
	}
	.lesson-actions {
		margin-top: 1.1rem;
		flex-wrap: wrap;
		gap: 0.45rem;
	}
	.home-calendar {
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
		@container workspace (width >= 44rem) {
			.calendar-disclosure::details-content {
				content-visibility: visible;
			}
			.calendar-disclosure summary {
				display: none;
			}
		}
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
		font: 620 var(--type-panel)/1.25 var(--font-display);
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
		font-size: 1rem;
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
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		color: var(--primary);
	}
	@container workspace (width < 44rem) {
		.home-layout {
			grid-template-columns: minmax(0, 1fr);
			gap: 1.4rem;
		}
		.agenda,
		.reference {
			gap: 1.4rem;
		}
		.home-calendar {
			padding: 0.1rem clamp(0.25rem, 2cqw, 1rem);
		}
		.calendar-disclosure :global(.lesson-calendar) {
			max-width: 36rem;
			margin-inline: auto;
		}
	}
	@container workspace (width <= 35rem) {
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
	@container workspace (width < 20rem) {
		.empty-lesson :global(.teaching-object) {
			display: none;
		}
		.lesson-overview {
			flex-wrap: wrap;
		}
	}
</style>
