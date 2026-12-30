<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { formatLessonDate } from '#lib/teaching/calendar.js';
	import { currentAcademicYear } from '#lib/domain/academic-year.js';
	import type { CalendarCommand, CalendarSettings } from '#lib/domain/calendar-subscription.js';

	type Mapping = Extract<CalendarCommand, { action: 'connect' }>['mappings'][number];
	let {
		settings,
		pending,
		urlChanged,
		onconnect,
		onchange
	}: {
		settings: CalendarSettings;
		pending: CalendarCommand['action'] | null;
		urlChanged: boolean;
		onconnect: (mappings: Mapping[]) => Promise<void>;
		onchange?: (dirty: boolean) => void;
	} = $props();
	const busy = $derived(pending !== null || urlChanged);
	const courses = $derived([...new Set(settings.connection?.events.map((event) => event.course) ?? [])]);
	let now = $state(Date.now());
	const upcoming = $derived(
		settings.connection?.events.filter((event) => !event.cancelled && Date.parse(event.startsAt) > now) ?? []
	);
	const availableContexts = $derived.by(() => {
		const currentYear = currentAcademicYear();
		return settings.contexts.filter((context) => context.academicYear === currentYear);
	});
	let choices = $state<Mapping[]>(untrack(() => courses.map((course) => ({ course, contextId: '', adoptions: [] }))));
	const selected = $derived(
		choices.filter((choice) => availableContexts.some((context) => context.id === choice.contextId))
	);
	let attempted = $state(false);
	let controls = $state<HTMLDivElement | null>(null);
	const candidateLessons = (contextId: string, startsAt: string, endsAt: string) =>
		settings.contexts
			.find((context) => context.id === contextId)
			?.lessons.filter(
				(lesson) =>
					new Date(lesson.startsAt).getTime() === new Date(startsAt).getTime() &&
					new Date(lesson.endsAt).getTime() === new Date(endsAt).getTime()
			) ?? [];
	const unresolved = $derived(
		selected.some((choice) =>
			upcoming.some(
				(event) =>
					event.course === choice.course &&
					candidateLessons(choice.contextId, event.startsAt, event.endsAt).length > 0 &&
					!choice.adoptions.some((item) => item.key === event.key)
			)
		)
	);
	const connect = async () => {
		if (busy) return;
		now = Date.now();
		attempted = true;
		if (!selected.length || unresolved) {
			await tick();
			controls?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
			return;
		}
		await onconnect(
			selected.map((choice) => ({
				...choice,
				adoptions: choice.adoptions.filter((item) => upcoming.some((event) => event.key === item.key))
			}))
		);
	};
	const updateContext = (course: string, contextId: string) => {
		now = Date.now();
		choices = choices.map((choice) => (choice.course === course ? { ...choice, contextId, adoptions: [] } : choice));
		onchange?.(choices.some((choice) => Boolean(choice.contextId)));
	};
	const updateAdoption = (course: string, key: string, lessonId: string) => {
		choices = choices.map((choice) =>
			choice.course === course
				? {
						...choice,
						adoptions: [
							...choice.adoptions.filter((item) => item.key !== key),
							...(lessonId ? [{ key, lessonId }] : [])
						]
					}
				: choice
		);
		onchange?.(choices.some((choice) => Boolean(choice.contextId)));
	};
</script>

<div class="grid min-w-0 gap-4" bind:this={controls}>
	<header>
		<h3 id="calendar-mappings-heading" tabindex="-1" class="item-title">Associer les cours</h3>
		{#if settings.connection?.previewAt}
			<p class="mt-1 text-sm text-muted-foreground">
				Aperçu du {formatLessonDate(settings.connection.previewAt)} · valable 30 minutes
			</p>
		{/if}
	</header>
	{#if urlChanged}
		<p class="text-sm font-medium" role="status">Examinez le nouveau lien pour mettre à jour cet aperçu.</p>
	{/if}
	{#if !choices.length}
		<p class="text-sm text-muted-foreground">Aucune séance avec horaires dans cet aperçu.</p>
	{:else if !availableContexts.length}
		<p class="text-sm text-muted-foreground">
			Associez d’abord une classe de l’année en cours à un cours dans « Classe et planning ».
		</p>
	{:else}
		{#if attempted && !selected.length}
			<p id="calendar-mapping-error" role="alert" class="text-sm text-destructive">
				Choisissez au moins un cours à importer.
			</p>
		{/if}
		<div class="divide-y divide-border">
			{#each choices as choice, index (choice.course)}
				{@const events = upcoming.filter((event) => event.course === choice.course)}
				<fieldset class="min-w-0 py-4 first:pt-0 last:pb-0">
					<legend class="sr-only">{choice.course}</legend>
					<div class="grid min-w-0 items-center gap-x-6 gap-y-3 @lg/calendar:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
						<div class="text-sm">
							<p class="font-semibold wrap-anywhere">{choice.course}</p>
							<p class="text-muted-foreground">
								{events.length || 'Aucune'} séance{events.length > 1 ? 's' : ''} à venir
							</p>
						</div>
						<div class="grid min-w-0 gap-2">
							<label for={`calendar-course-${index}`} class="text-sm font-medium"
								>Module Campus<span class="sr-only">{` pour ${choice.course} (optionnel)`}</span></label
							>
							<NativeSelect.Root
								id={`calendar-course-${index}`}
								value={choice.contextId}
								aria-invalid={attempted && !selected.length ? true : undefined}
								aria-describedby={attempted && !selected.length ? 'calendar-mapping-error' : undefined}
								class="w-full min-w-0"
								disabled={busy}
								onchange={(event) => updateContext(choice.course, event.currentTarget.value)}
							>
								<NativeSelect.Option value="">Ne pas importer ce cours</NativeSelect.Option>
								{#each availableContexts as context (context.id)}
									<NativeSelect.Option value={context.id}>{context.label}</NativeSelect.Option>
								{/each}
							</NativeSelect.Root>
						</div>
					</div>
					{#if choice.contextId && events.length}
						<ul class="mt-3 grid min-w-0 gap-2">
							{#each events as event, eventIndex (event.key)}
								{@const candidates = candidateLessons(choice.contextId, event.startsAt, event.endsAt)}
								{@const adoption = choice.adoptions.find((item) => item.key === event.key)}
								{@const missing = attempted && !adoption}
								{@const id = `calendar-adopt-${index}-${eventIndex}`}
								<li class="min-w-0 text-sm wrap-anywhere">
									<p class="text-muted-foreground">{formatLessonDate(event.startsAt)} · {event.title}</p>
									{#if candidates.length}
										<div class="mt-2 grid min-w-0 gap-2 rounded-lg bg-muted p-3">
											<label for={id} class="font-medium"
												>Séance existante<span class="sr-only">{` pour ${event.title}`}</span></label
											>
											<p id={`${id}-help`} class="text-muted-foreground">
												Associez la séance du même créneau pour conserver sa préparation et éviter un doublon.
											</p>
											<NativeSelect.Root
												{id}
												value={adoption?.lessonId ?? ''}
												aria-describedby={`${id}-help${missing ? ' ' + id + '-error' : ''}`}
												aria-required="true"
												aria-invalid={missing ? true : undefined}
												class="w-full min-w-0"
												disabled={busy}
												onchange={(change) => updateAdoption(choice.course, event.key, change.currentTarget.value)}
											>
												<NativeSelect.Option value="">Choisir la séance existante</NativeSelect.Option>
												{#each candidates as lesson (lesson.id)}
													<NativeSelect.Option value={lesson.id}>{lesson.title}</NativeSelect.Option>
												{/each}
											</NativeSelect.Root>
											{#if missing}
												<p id={`${id}-error`} class="text-destructive" role="alert">Choisissez une séance existante.</p>
											{/if}
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</fieldset>
			{/each}
		</div>
		<div class="flex flex-col gap-3 @2xl/calendar:flex-row @2xl/calendar:items-center @2xl/calendar:justify-between">
			<p class="max-w-prose text-sm leading-relaxed text-muted-foreground">
				Seules les séances à venir avec horaires seront importées. L’école gère les horaires et les intitulés. Vos
				préparations et les pages publiées restent inchangées.
			</p>
			<Button type="button" disabled={busy} onclick={connect}>
				{pending === 'connect' ? 'Connexion en cours…' : 'Connecter les cours sélectionnés'}
			</Button>
		</div>
	{/if}
</div>
