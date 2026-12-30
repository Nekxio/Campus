<script lang="ts">
	import { parseDate, type DateValue } from '@internationalized/date';
	import { tick } from 'svelte';
	import { SvelteURL } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import {
		teachingTimeZone,
		teachingMonth,
		formatTeachingDate,
		formatTeachingTime,
		formatLessonDate
	} from '#lib/teaching/calendar.js';
	import type { HomeData } from '#lib/teaching/types.js';
	let { data, nextLesson = null }: { data: HomeData['calendar']; nextLesson?: HomeData['nextLesson'] } = $props();
	const month = $derived(parseDate(`${data.month}-01`));
	const dates = $derived(new Set(data.lessonDates));
	const courses = $derived.by(() => {
		const entries = Object.values(data.lessonTimes ?? {}).flat();
		return Array.from(
			new Map(entries.filter((item) => item.moduleId).map((item) => [item.moduleId, item.moduleTitle]))
		);
	});
	const currentMonth = teachingMonth(new Date()).month;
	const nextMonth = $derived(nextLesson ? teachingMonth(new Date(nextLesson.startsAt)).month : null);
	let loading = $state(false);
	let error = $state('');
	let openDay = $state<string | null>(null);
	let selectedDay = $state<string | null>(null);
	let dayHeading = $state<HTMLParagraphElement>();
	const selectedLessons = $derived(selectedDay ? (data.lessonTimes?.[selectedDay] ?? []) : []);
	const lessonTimeLabel = (lesson: { startsAt: string; endsAt: string }) => {
		const start = formatTeachingDate(lesson.startsAt, 'full');
		const end = formatTeachingDate(lesson.endsAt, 'full');
		return start === end
			? `${formatTeachingTime(lesson.startsAt)} – ${formatTeachingTime(lesson.endsAt)}`
			: `${formatLessonDate(lesson.startsAt)} – ${formatLessonDate(lesson.endsAt)}`;
	};
	const changeMonth = async (value: DateValue | undefined) => {
		if (!value || loading) return;
		const requested = value.toString().slice(0, 7);
		if (requested === data.month) return;
		const destination = new SvelteURL(page.url.href);
		destination.searchParams.set('mois', requested);
		const focused = document.activeElement;
		const calendar = focused?.closest('.lesson-calendar');
		selectedDay = null;
		openDay = null;
		loading = true;
		error = '';
		try {
			await goto(`${destination.pathname}${destination.search}${destination.hash}` as ResolvedPathname, {
				reset: false
			});
		} catch {
			error = 'Ce mois n’a pas pu être chargé. Réessayez.';
		} finally {
			loading = false;
			await tick();
			// Native disabled controls may release keyboard focus during the month request.
			if (document.activeElement === document.body && focused instanceof HTMLElement && calendar) {
				const target = focused.isConnected ? focused : calendar.querySelector<HTMLButtonElement>('button:enabled');
				target?.focus();
			}
		}
	};
</script>

{#snippet marker(moduleId?: string, dayLessons = selectedLessons)}
	<span
		class="lesson-dot"
		data-course={courses.length <= 4
			? courses.findIndex(([id]) => id === moduleId)
			: dayLessons.findIndex((lesson) => lesson.moduleId === moduleId)}
		aria-hidden="true"
	></span>
{/snippet}
<div class="lesson-calendar" aria-busy={loading}>
	<Calendar
		type="single"
		locale="fr-FR"
		calendarLabel="Calendrier des séances"
		weekStartsOn={1}
		bind:placeholder={() => month, (value) => void changeMonth(value)}
		disabled={loading}
		readonly
		minValue={parseDate('0001-01-01')}
		maxValue={parseDate('9999-12-31')}
		aria-label="Calendrier des séances du mois"
		class="w-full bg-transparent p-0 [--cell-size:2.75rem]"
	>
		{#snippet day({ day, outsideMonth })}
			{@const lessons = outsideMonth ? [] : (data.lessonTimes?.[day.toString()] ?? [])}
			{#if lessons.length}
				<Tooltip.Root
					disableCloseOnTriggerClick
					open={openDay === day.toString()}
					onOpenChange={(open) => {
						if (open) openDay = day.toString();
						else if (openDay === day.toString()) openDay = null;
					}}
				>
					<Tooltip.Trigger
						class="lesson-day lesson-trigger"
						disabled={loading}
						onpointerdown={(event) => {
							if (event.pointerType === 'touch') event.preventDefault();
						}}
						onclick={async () => {
							openDay = null;
							selectedDay = selectedDay === day.toString() ? null : day.toString();
							await tick();
							if (selectedDay) dayHeading?.scrollIntoView({ block: 'nearest' });
						}}
						aria-expanded={selectedDay === day.toString()}
					>
						<span aria-hidden="true">{day.day}</span>
						<span class="sr-only"
							>{formatTeachingDate(day.toDate(teachingTimeZone).toISOString(), 'full')}, {lessons.length === 1
								? 'séance planifiée'
								: `${lessons.length} séances planifiées`}</span
						>
						<span class="markers" aria-hidden="true">
							{#if lessons.length > 3}
								<span class="count">×{lessons.length}</span>
							{:else}
								{#each lessons as lesson, index (lesson.id ?? index)}{@render marker(lesson.moduleId, lessons)}{/each}
							{/if}
						</span>
					</Tooltip.Trigger>
					<Tooltip.Content side="top" role="tooltip"
						><span class="grid gap-1"
							>{#each lessons as lesson, index (index)}<span>{lessonTimeLabel(lesson)} {lesson.moduleTitle ?? ''}</span
								>{/each}</span
						></Tooltip.Content
					>
				</Tooltip.Root>
			{:else}
				<span class={['lesson-day', { outside: outsideMonth }]}>
					<span aria-hidden="true">{day.day}</span>
					<span class="sr-only"
						>{formatTeachingDate(day.toDate(teachingTimeZone).toISOString(), 'full')}{dates.has(day.toString())
							? ', séance planifiée'
							: ''}</span
					>
					{#if !outsideMonth && dates.has(day.toString())}<span class="lesson-dot" aria-hidden="true"></span>{/if}
				</span>
			{/if}
		{/snippet}
	</Calendar>
	{#if selectedDay && selectedLessons.length}
		<div aria-live="polite" class="mt-3 border-t pt-2">
			<p bind:this={dayHeading} class="scroll-mb-28 text-sm font-semibold">
				{formatTeachingDate(parseDate(selectedDay).toDate(teachingTimeZone).toISOString(), 'full')}
			</p>
			<ul>
				{#each selectedLessons as lesson, index (lesson.id ?? index)}<li>
						{#if lesson.moduleId}<a
								class="flex min-h-11 flex-col justify-center gap-1 py-2 text-sm wrap-anywhere text-muted-foreground hover:underline"
								href={resolve(
									`/enseignant/modules/[moduleId]/atelier?contexte=${lesson.contextId}&classe=${lesson.classId}&seance=${lesson.id}`,
									{ moduleId: lesson.moduleId }
								)}
							>
								<strong class="flex items-center gap-2 text-primary"
									>{@render marker(lesson.moduleId)}{lesson.moduleTitle}</strong
								><span>{lessonTimeLabel(lesson)} · {lesson.className} · {lesson.title}</span></a
							>
						{:else}<span class="text-sm">{lessonTimeLabel(lesson)}</span>{/if}
					</li>{/each}
			</ul>
		</div>
	{/if}
	{#if !selectedLessons.length && courses.length > 1 && courses.length <= 4}
		<ul class="mt-3 grid gap-2 text-sm" aria-label="Cours du mois">
			{#each courses as [id, title] (id)}
				<li class="flex items-center gap-2 wrap-anywhere">{@render marker(id)}{title}</li>
			{/each}
		</ul>
	{/if}
	{#if error}<p role="alert" class="mt-3 text-sm text-destructive">{error}</p>{/if}
	{#if loading}<p role="status" class="mt-3 text-start text-xs text-muted-foreground">
			Chargement des séances…
		</p>{:else if dates.size === 0}<p class="mt-3 text-start text-xs text-muted-foreground">
			Aucune séance planifiée pour ce mois.
		</p>{/if}
	{#if currentMonth !== data.month && currentMonth !== nextMonth}
		<Button
			variant="link"
			class="mt-2 w-full whitespace-normal"
			disabled={loading}
			onclick={() => changeMonth(parseDate(`${currentMonth}-01`))}>Mois en cours</Button
		>
	{/if}
	{#if nextMonth && nextMonth !== data.month}
		<Button
			variant="link"
			class="mt-2 w-full whitespace-normal"
			disabled={loading}
			onclick={() => changeMonth(parseDate(`${nextMonth}-01`))}>Mois de la prochaine séance</Button
		>
	{/if}
</div>

<style>
	.lesson-calendar {
		min-width: 0;
		padding-block-end: 0.5rem;
	}
	.lesson-calendar :global(:is(td, th)) {
		flex: 1;
		min-width: 0;
		width: auto;
	}
	.lesson-calendar :global(tbody tr) {
		margin-top: 0.18rem;
	}
	.lesson-calendar :global(td) {
		font-variant-numeric: tabular-nums;
	}
	.lesson-calendar :global(.lesson-day) {
		display: grid;
		grid-template-rows: 1.25rem 0.375rem;
		gap: 0.25rem;
		align-content: center;
		justify-items: center;
		min-height: 2.75rem;
		font-size: 0.875rem;
	}
	.lesson-calendar :global(.lesson-trigger) {
		font-weight: 650;
		border-radius: var(--radius);

		width: 100%;
		cursor: pointer;
		border: 0;
		background: transparent;
		color: inherit;
	}
	.lesson-calendar :global(.lesson-trigger:hover) {
		background: var(--accent);
		color: var(--accent-foreground);
	}
	.lesson-calendar :global(.lesson-trigger[aria-expanded='true']) {
		background: var(--primary);
		color: var(--primary-foreground);
	}
	.markers {
		display: flex;
		align-items: center;
		gap: 3px;
	}
	.count {
		font-size: 0.7rem;
	}
	.lesson-dot[data-course='1'] {
		background: var(--accent-sage-swatch);
		border-radius: 1px;
		transform: rotate(45deg);
	}
	.lesson-dot[data-course='2'] {
		background: var(--accent-blue-swatch);
		border-radius: 1px;
	}
	.lesson-dot[data-course='3'] {
		background: transparent;
		color: var(--accent-violet-swatch);
		border: 2px solid currentColor;
	}
	:global(.lesson-trigger[aria-expanded='true']) .lesson-dot {
		color: inherit;
		background: currentColor;
	}
	.outside {
		color: var(--muted-foreground);
	}
	.lesson-dot {
		display: inline-block;
		width: 0.375rem;
		height: 0.375rem;
		border-radius: 50%;
		background: var(--accent-coral-swatch);
		flex-shrink: 0;
	}
</style>
