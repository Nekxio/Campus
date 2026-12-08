<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import CheckIcon from '@lucide/svelte/icons/check';
	import TargetIcon from '@lucide/svelte/icons/target';
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import ListChecksIcon from '@lucide/svelte/icons/list-checks';
	import CalendarDaysIcon from '@lucide/svelte/icons/calendar-days';
	import LinkIcon from '@lucide/svelte/icons/link';
	import NotebookPenIcon from '@lucide/svelte/icons/notebook-pen';
	import CircleHelpIcon from '@lucide/svelte/icons/circle-help';
	import { onMount, tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatCourseDeadline, selectRailDeadline, type CourseSupportSelection } from './course-presentation.js';
	import {
		courseLocation,
		coursePath,
		courseReferenceRowId,
		courseSupportsUrl,
		courseUrl,
		type CourseHref,
		type CourseLinkClick
	} from './course-navigation.js';
	import { buildCourseReader, otherDeadlinesAnchor, resolveCourseReference } from './course-reader.js';
	import type { CourseTab } from '#lib/domain/course-reader-config.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import PublicHeader from '#lib/components/publication/PublicHeader.svelte';
	import CourseSearch from './CourseSearch.svelte';
	import CopyLink from '#lib/components/shared/CopyLink.svelte';
	import LegalFooter from '#lib/components/legal/LegalFooter.svelte';
	import ModuleCourseContent from '#lib/components/publication/ModuleCourseContent.svelte';
	import QuizCourseRooms from '#lib/components/quizzes/QuizCourseRooms.svelte';
	import { publicationSections, type PublicModuleData } from '#lib/domain/publication.js';
	let {
		data,
		preview = false,
		navigation = 'tabs',
		activeSection = $bindable()
	}: {
		data: PublicModuleData;
		preview?: boolean;
		navigation?: 'tabs' | 'external';
		activeSection?: string;
	} = $props();
	const publicSections = [
		publicationSections[0],
		{ id: 'quiz', label: 'Quiz' } as const,
		...publicationSections.slice(1)
	];
	const courseSections = $derived(
		data.snapshot.objectives.length
			? [
					{ id: 'objectives', label: 'Objectifs du module' } as const,
					...(preview ? publicationSections : publicSections)
				]
			: preview
				? publicationSections
				: publicSections
	);
	const wideReader = new MediaQuery('(min-width: 64rem)');
	const sectionIcons = {
		objectives: TargetIcon,
		supports: BookOpenIcon,
		quiz: CircleHelpIcon,
		dossiers: ListChecksIcon,
		ressources: LinkIcon,
		suivi: NotebookPenIcon
	};
	let hydrated = $state(false);
	const compactReader = $derived(!hydrated || (!preview && !wideReader.current));
	let hasNavigated = $state(false);
	let sectionsOpen = $state(false);
	let sectionFocus: string | null = null;
	const renderedAt = Date.now();
	let deadlineNow = $state(renderedAt);
	const idPrefix = $derived(`${preview ? 'review' : 'cours'}-${data.contextId}`);
	const externalNavigation = $derived(preview && navigation === 'external');
	const currentUrl = $derived(page.shallow?.url ?? page.url);
	const previewPrefix = $derived(externalNavigation ? idPrefix : undefined);
	const references = $derived(data.snapshot.reader ?? {});
	const course = $derived(buildCourseReader(data.snapshot, references));
	const requestedLocation = $derived(courseLocation(currentUrl, previewPrefix));
	const supportsFallbackUrl = $derived(
		requestedLocation.tab === 'supports' &&
			requestedLocation.document &&
			!course.referenceDocuments.some(({ id }) => id === requestedLocation.document)
			? new URL(courseUrl(currentUrl, { tab: 'supports' }, previewPrefix, { clearSupports: true }), currentUrl.href)
			: undefined
	);
	const location = $derived.by(() => {
		const target = supportsFallbackUrl
			? { ...requestedLocation, supports: courseLocation(supportsFallbackUrl, previewPrefix).supports }
			: requestedLocation;
		if (target.anchor === idPrefix) return { ...target, anchor: undefined };
		if (target.anchor && !target.document && !target.exercise && !target.dossier) {
			const resolved = resolveCourseReference({ ...target, tab: target.tab ?? 'dossiers' }, course, data.snapshot);
			if (resolved && (resolved.document || !target.tab)) return { ...target, ...resolved };
		}
		return target;
	});
	const selectedSection = $derived(
		courseSections.find((section) => section.id === (location.tab ?? activeSection)) ?? courseSections[0]
	);
	const referenceReturnAnchor = $derived(
		selectedSection.id === 'supports' &&
			!location.document &&
			!location.exercise &&
			course.referenceDocuments.some(({ id }) => courseReferenceRowId(idPrefix, id) === location.anchor)
			? location.anchor
			: undefined
	);
	const description = $derived(
		data.snapshot.description
			.trim()
			.split(/\n[\t ]*\n/)
			.filter(Boolean)
	);
	const railDeadline = $derived(selectRailDeadline(course.deadlines, deadlineNow));
	const railDossier = $derived(course.dossiers.find((dossier) => dossier.id === railDeadline?.assessmentId));
	const upcomingDeadline = $derived(railDeadline !== null && Date.parse(railDeadline.dueAt) >= deadlineNow);
	const refreshDeadlineTime = () => {
		deadlineNow = Date.now();
	};
	const refreshDeadlineInForeground = () => {
		if (document.visibilityState === 'visible') refreshDeadlineTime();
	};
	onMount(() => {
		hydrated = true;
		refreshDeadlineInForeground();
	});
	$effect(() => {
		if (!railDeadline || !upcomingDeadline) return;
		// A deadline is still upcoming at the cutoff itself. Limit long waits to the browser's timer range.
		const delay = Date.parse(railDeadline.dueAt) + 1 - Math.max(Date.now(), deadlineNow);
		const timer = setTimeout(refreshDeadlineTime, Math.min(2 ** 31 - 1, Math.max(delay, 1)));
		return () => clearTimeout(timer);
	});
	const anchorId = (anchor: string) => (preview ? `${idPrefix}-${anchor}` : anchor);
	const href: CourseHref = (destination, options) =>
		courseUrl(supportsFallbackUrl ?? currentUrl, destination, previewPrefix, {
			...options,
			serverPreview: !hydrated
		});
	const navigate = async (path: string, replace = false) => {
		if (path === coursePath(currentUrl)) return;
		await goto(path as ResolvedPathname, { shallow: preview, reset: false, replace, state: page.state });
	};
	const focusTarget = async (...ids: (string | undefined)[]) => {
		await tick();
		for (const id of ids) {
			const target = id && document.getElementById(id);
			if (!target) continue;
			for (
				let disclosure = target.closest('details');
				disclosure;
				disclosure = disclosure.parentElement?.closest('details') ?? null
			)
				disclosure.open = true;
			target.focus({ preventScroll: true });
			target.scrollIntoView({ block: 'start', behavior: 'instant' });
			return;
		}
	};
	const focusSection = (tab: string) => focusTarget(`${idPrefix}-${tab}`);
	const view = $derived({
		tab: selectedSection.id,
		exercise: selectedSection.id === 'supports' ? location.exercise : undefined,
		document: selectedSection.id === 'supports' ? location.document : undefined,
		lesson: selectedSection.id === 'suivi' ? location.lesson : undefined,
		dossier: selectedSection.id === 'dossiers' ? location.dossier : undefined,
		section: selectedSection.id === 'dossiers' ? location.section : undefined,
		anchor: location.anchor
	});
	type View = typeof view;
	const exactTarget = ({ exercise, document, lesson, dossier, section, anchor }: View): string | undefined => {
		if (anchor) return anchor === referenceReturnAnchor ? anchor : anchorId(anchor);
		if (exercise) return `${idPrefix}-exercise-title`;
		if (document) return `${idPrefix}-reference-title`;
		if (lesson) return `${idPrefix}-lesson-detail-title`;
		return dossier ? `${idPrefix}-dossier-${section ?? 'title'}` : undefined;
	};
	const returnTarget = (previous?: View): string | undefined => {
		if (previous?.exercise) return `${idPrefix}-exercise-${previous.exercise}`;
		if (previous?.document) return courseReferenceRowId(idPrefix, previous.document);
		if (previous?.lesson) return `${idPrefix}-lesson-card-${previous.lesson}`;
		return previous?.dossier ? `${idPrefix}-dossier-${previous.dossier}` : undefined;
	};
	let previousView: View | undefined;
	let focusPath: string | undefined;
	let tabPath: string | undefined;
	$effect(() => {
		const next = view;
		const path = coursePath(currentUrl);
		untrack(() => {
			const previous = previousView;
			previousView = next;
			const focusRequested = focusPath === path;
			const tabChanged = tabPath === path;
			focusPath = tabPath = undefined;
			if (
				tabChanged ||
				(!focusRequested &&
					previous &&
					Object.keys(next).every((key) => next[key as keyof View] === previous[key as keyof View]))
			)
				return;
			// A native fragment can change while SvelteKit loads the initial reader.
			const initialAnchor =
				!previous && !preview && window.location.hash !== currentUrl.hash
					? courseLocation(new URL(window.location.href)).anchor
					: undefined;
			const target = exactTarget(
				initialAnchor && initialAnchor !== idPrefix ? { ...next, anchor: initialAnchor } : next
			);
			if (target || focusRequested || (previous && exactTarget(previous))) {
				const returning = previous?.tab === next.tab && !target ? returnTarget(previous) : undefined;
				void focusTarget(target, returning, `${idPrefix}-${next.tab}-title`, `${idPrefix}-${next.tab}`);
			}
		});
	});
	const onCourseLink: CourseLinkClick = (event) => {
		if (
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey ||
			event.defaultPrevented
		)
			return;
		const link = event.currentTarget as HTMLAnchorElement;
		const destination = new URL(link.href);
		const path = coursePath(destination);
		event.preventDefault();
		if (path === coursePath(currentUrl)) {
			void focusTarget(exactTarget(view), `${idPrefix}-${selectedSection.id}-title`);
			return;
		}
		if (courseLocation(destination, previewPrefix).tab !== selectedSection.id) hasNavigated = true;
		focusPath = path;
		void navigate(path);
	};
	const updateSupports = (selection: CourseSupportSelection, replace: boolean) =>
		navigate(courseSupportsUrl(supportsFallbackUrl ?? currentUrl, selection), replace);
	const changeSection = async (id: string) => {
		const tab = courseSections.find((section) => section.id === id)?.id;
		if (!tab || tab === selectedSection.id) return;
		hasNavigated = true;
		if (externalNavigation) activeSection = tab;
		else {
			tabPath = href({ tab });
			await navigate(tabPath);
		}
	};
	const selectSection = async (id: CourseTab) => {
		await changeSection(id);
		sectionFocus = id;
		sectionsOpen = false;
	};
	const invalidDestination = $derived(
		!referenceReturnAnchor &&
			(location.dossier || location.exercise || location.document || location.lesson || location.anchor) &&
			!resolveCourseReference({ ...location, tab: selectedSection.id }, course, data.snapshot)
	);
	const closeSectionsFocus = (event: Event) => {
		const id = sectionFocus;
		sectionFocus = null;
		if (!id) return;
		event.preventDefault();
		void focusSection(id);
	};
	const openSectionsFocus = (event: Event) => {
		event.preventDefault();
		document.getElementById(`${idPrefix}-sections`)?.querySelector<HTMLElement>('[aria-current]')?.focus();
	};
	const closeWideSections = () => {
		if (sectionsOpen && window.matchMedia('(min-width: 64rem)').matches) {
			sectionFocus = selectedSection.id;
			sectionsOpen = false;
		}
	};
</script>

<svelte:window onresize={closeWideSections} onpageshow={refreshDeadlineInForeground} />
<svelte:document onvisibilitychange={refreshDeadlineInForeground} />

{#snippet sectionContent(sectionId: (typeof publicSections)[number]['id'] | 'objectives')}
	{#if sectionId === 'objectives'}
		<section class="objectives-view" id={`${idPrefix}-objectives`} tabindex="-1">
			<h2 id={`${idPrefix}-objectives-title`} tabindex="-1"><TargetIcon aria-hidden="true" />Objectifs du module</h2>

			<ul class="objective-rows">
				{#each data.snapshot.objectives as objective, index (`${index}-${objective}`)}<li>
						<CheckIcon aria-hidden="true" /><span>{objective}</span>
					</li>{/each}
			</ul>
		</section>
	{:else if sectionId === 'quiz'}
		<QuizCourseRooms
			contextId={data.contextId}
			lessons={data.snapshot.lessonNotes}
			{idPrefix}
			active={hydrated && selectedSection.id === 'quiz'}
		/>
	{:else}
		<ModuleCourseContent
			snapshot={data.snapshot}
			{idPrefix}
			{renderedAt}
			onlySection={sectionId}
			{course}
			{references}
			{location}
			{href}
			{anchorId}
			{onCourseLink}
			{updateSupports}
		/>
	{/if}
{/snippet}

{#snippet courseLayout()}
	<div class="course-columns">
		<div class="course-panels min-w-0" data-navigated={hasNavigated}>
			{#if externalNavigation || compactReader}
				{@render sectionContent(selectedSection.id)}
			{:else}
				{#each courseSections as section (section.id)}
					<Tabs.Content
						value={section.id}
						class="min-w-0 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
					>
						{@render sectionContent(section.id)}
					</Tabs.Content>
				{/each}
			{/if}
		</div>
	</div>
{/snippet}

{#snippet content()}
	<svelte:element
		this={preview ? 'section' : 'main'}
		id={idPrefix}
		tabindex="-1"
		class={['public-course mx-auto', { preview }]}
	>
		{#if !preview}<div class="course-utilities">
				{#if data.classPath}
					<Button href={data.classPath} variant="link" class="min-h-11 px-0"
						><ArrowLeftIcon data-icon="inline-start" aria-hidden="true" />Retour à la classe</Button
					>
				{/if}<CopyLink href={coursePath(currentUrl)} label="Copier le lien de cette page" />
			</div>{/if}
		<header class="course-introduction">
			<div class="course-heading">
				<svelte:element
					this={preview ? 'h2' : 'h1'}
					class={['course-title', preview ? 'font-semibold tracking-tight' : 'page-title']}
					>{data.snapshot.title}</svelte:element
				>
				{#if preview}
					<p class="text-sm text-muted-foreground">
						{data.snapshot.className} · {data.snapshot.academicYear}
					</p>
				{/if}
				{#each description as paragraph, index (index)}
					<p class="course-description whitespace-pre-line text-muted-foreground">{paragraph}</p>
				{/each}
				{#if course.dossiers.length}
					<div class="flex flex-wrap gap-x-5">
						{#each course.dossiers as dossier (dossier.id)}
							<Button
								href={href({ tab: 'dossiers', dossier: dossier.id, section: 'consignes' })}
								onclick={onCourseLink}
								variant="link"
								class="min-h-11 px-0 underline underline-offset-4"
								>Ouvrir {dossier.semester ? `le ${dossier.shortTitle}` : dossier.title}</Button
							>
						{/each}
					</div>
				{/if}
			</div>
		</header>
		{#if !preview}<CourseSearch snapshot={data.snapshot} {href} {onCourseLink} />{/if}
		{#if railDeadline && !(location.dossier === railDossier?.id && location.section === 'remise')}
			<section class="deadline-reminder" aria-label={upcomingDeadline ? 'Prochaine échéance' : 'Dernière échéance'}>
				<div class="deadline-copy">
					<p class="deadline-date">
						<CalendarDaysIcon aria-hidden="true" />
						<time datetime={railDeadline.dueAt}>
							{formatCourseDeadline(railDeadline.dueAt)}
						</time>
					</p>
					<p class="deadline-detail">
						{upcomingDeadline ? 'Prochaine échéance' : 'Dernière échéance'} · {railDeadline.label}{!upcomingDeadline
							? ' · échéance passée'
							: ''}
					</p>
				</div>
				<Button
					href={href(
						railDossier
							? { tab: 'dossiers', dossier: railDossier.id, section: 'remise' }
							: { tab: 'dossiers', anchor: otherDeadlinesAnchor }
					)}
					onclick={onCourseLink}
					variant="ghost"
					class="min-h-11"
				>
					<FileTextIcon aria-hidden="true" />
					Voir les modalités de remise
				</Button>
			</section>
		{/if}
		{#if invalidDestination}
			<div class="mb-3 text-sm text-muted-foreground">
				<p>Ce lien ne mène plus à une fiche du module.</p>
				<Button
					href={href({ tab: courseSections[0].id })}
					onclick={onCourseLink}
					variant="link"
					class="min-h-11 px-0 underline underline-offset-4">Retour à l’accueil du module</Button
				>
			</div>
		{/if}
		{#if externalNavigation}
			{@render courseLayout()}
		{:else}
			{#if !hydrated}
				<details class="mb-4 rounded-control border border-input">
					<summary class="min-h-11 cursor-pointer rounded-control px-3 py-2 text-sm leading-7 font-medium">
						Changer de rubrique<span class="text-muted-foreground"> · {selectedSection.label}</span>
					</summary>
					<nav aria-label="Rubriques du cours" class="flex flex-col gap-1 px-2 pb-2">
						{#each courseSections as section (section.id)}
							{@const Icon = sectionIcons[section.id]}
							<Button
								href={href({ tab: section.id })}
								variant={section.id === selectedSection.id ? 'secondary' : 'ghost'}
								class="min-h-11 justify-start text-left whitespace-normal"
								aria-current={section.id === selectedSection.id ? 'location' : undefined}
								><Icon data-icon="inline-start" aria-hidden="true" />{section.label}</Button
							>
						{/each}
					</nav>
				</details>
			{:else if !preview}
				<div class="compact-course-navigation">
					<Sheet.Root bind:open={sectionsOpen}>
						<Sheet.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="outline"
									class="w-full justify-between gap-3 text-left"
									aria-label={`Changer de rubrique : ${selectedSection.label}`}
								>
									{@const Icon = sectionIcons[selectedSection.id]}
									<span class="section-label"><Icon aria-hidden="true" />{selectedSection.label}</span>
									<ChevronDownIcon data-icon="inline-end" aria-hidden="true" />
								</Button>
							{/snippet}
						</Sheet.Trigger>
						<Sheet.Content
							side="bottom"
							class="course-sections-sheet max-h-[85dvh] min-h-0 gap-0 overflow-y-auto overscroll-contain motion-reduce:animate-none motion-reduce:transition-none"
							onOpenAutoFocus={openSectionsFocus}
							onCloseAutoFocus={closeSectionsFocus}
						>
							<Sheet.Header class="pr-16">
								<Sheet.Title>Contenu du cours</Sheet.Title>
								<Sheet.Description class="sr-only">Choisissez une rubrique à consulter.</Sheet.Description>
							</Sheet.Header>
							<nav id={`${idPrefix}-sections`} aria-label="Rubriques du cours" class="flex flex-col gap-1 px-4 pb-6">
								{#each courseSections as section (section.id)}
									{@const Icon = sectionIcons[section.id]}
									<Button
										variant={section.id === selectedSection.id ? 'secondary' : 'ghost'}
										class="min-h-12 w-full justify-between gap-3 text-left"
										aria-current={section.id === selectedSection.id ? 'location' : undefined}
										onclick={() => selectSection(section.id)}
									>
										<span class="section-label"><Icon aria-hidden="true" />{section.label}</span>
										{#if section.id === selectedSection.id}<CheckIcon data-icon="inline-end" aria-hidden="true" />{/if}
									</Button>
								{/each}
							</nav>
						</Sheet.Content>
					</Sheet.Root>
				</div>
			{/if}
			{#if compactReader}
				<div class="student-tabs min-w-0">{@render courseLayout()}</div>
			{:else}
				<Tabs.Root
					bind:value={() => selectedSection.id, changeSection}
					orientation={wideReader.current && !preview ? 'vertical' : 'horizontal'}
					class="student-tabs min-w-0 gap-0"
				>
					<Tabs.List class="course-tabs-list" aria-label="Contenu du module">
						{#each courseSections as section (section.id)}
							{@const Icon = sectionIcons[section.id]}
							<Tabs.Trigger value={section.id} class="min-h-11 whitespace-normal"
								><Icon data-icon="inline-start" aria-hidden="true" />{section.label}</Tabs.Trigger
							>
						{/each}
					</Tabs.List>
					{@render courseLayout()}
				</Tabs.Root>
			{/if}
		{/if}
	</svelte:element>
{/snippet}

{#if preview}
	{@render content()}
{:else}
	<div class="public-reading-shell min-h-screen">
		<PublicHeader mainId={idPrefix} className={data.snapshot.className} academicYear={data.snapshot.academicYear} />
		{@render content()}
		<LegalFooter />
	</div>
{/if}

<style>
	.course-utilities {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		justify-content: space-between;
		align-items: start;
		margin-bottom: 0.85rem;
	}
	.public-course {
		container: course / inline-size;
		width: min(100%, 80rem);
		padding: 1.5rem max(1.25rem, env(safe-area-inset-right, 0px)) calc(4rem + env(safe-area-inset-bottom, 0px))
			max(1.25rem, env(safe-area-inset-left, 0px));
		overflow-wrap: anywhere;
	}
	.course-introduction {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		margin-bottom: 1rem;
	}
	.course-heading {
		min-width: 0;
	}
	.course-title {
		max-width: 100%;
		font-size: clamp(2rem, 2.6vw, 2.5rem);
		line-height: 1.4;
		letter-spacing: -0.035em;
		text-wrap: balance;
	}
	.public-course:not(.preview) .course-title {
		font-family: var(--font-reading);
		font-weight: 550;
		line-height: 1.12;
		font-size: clamp(2.15rem, 3.2vw, 3.3rem);
	}
	.course-heading > p {
		margin-top: 1rem;
	}
	.course-description {
		max-width: var(--reading-measure);
		font-size: 1rem;
		line-height: 1.65;
		text-wrap: pretty;
	}
	.course-heading .course-description {
		margin-top: 0.5rem;
	}
	.deadline-reminder {
		display: flex;
		min-width: 0;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem 1.5rem;
		padding: 1rem 1.25rem;
		margin-bottom: 1rem;
		background: var(--deadline);
		color: var(--deadline-foreground);
		border-radius: var(--radius-lg);
	}
	.deadline-copy {
		min-width: 0;
	}
	.deadline-date {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0.75rem;
		font-variant-numeric: tabular-nums;
		font-size: 1.125rem;
		font-weight: 600;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	.deadline-date time {
		flex: 1 1 10ch;
		min-width: 0;
	}
	.deadline-detail {
		margin-top: 0.5rem;
		font-size: 0.875rem;
		overflow-wrap: anywhere;
	}
	.course-columns {
		display: grid;
		min-width: 0;
		gap: 1.5rem;
		margin-top: 1.5rem;
	}
	.course-panels {
		min-width: 0;
		padding: 1rem;
		background: var(--card);
		border-radius: var(--radius-container);
	}
	:global(.course-sections-sheet) {
		padding-bottom: env(safe-area-inset-bottom, 0px);
	}
	.public-course :global(.course-tabs-list) {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.25rem;
		width: 100%;
		min-width: 0;
		height: auto;
	}
	.public-course :global(.course-tabs-list > [data-slot='tabs-trigger']) {
		min-height: 2.75rem;
		min-width: 0;
		height: auto;
		padding: 0.75rem 0.75rem;
		line-height: 1.4;
		touch-action: manipulation;
	}
	.public-course :global(.course-tabs-list > [data-slot='tabs-trigger']:last-child) {
		grid-column: 1 / -1;
	}
	.preview {
		min-height: auto;
		padding: 0;
	}
	.preview .course-panels {
		padding: 0;
		border: 0;
		background: transparent;
	}
	@container course (min-width: 44rem) {
		.public-course :global(.course-tabs-list) {
			grid-template-columns: repeat(5, minmax(0, 1fr));
		}
		.public-course :global(.course-tabs-list > [data-slot='tabs-trigger']:last-child) {
			grid-column: auto;
		}
		.public-course:not(.preview) .course-panels {
			padding: 1.5rem;
		}
	}
	@media (min-width: 64rem) {
		.compact-course-navigation {
			display: none;
		}
		.public-course:not(.preview) :global(.student-tabs[data-slot='tabs']) {
			display: grid;
			grid-template-columns: 13rem minmax(0, 1fr);
			gap: 2rem;
			align-items: start;
		}
		.public-course:not(.preview) :global(.course-tabs-list) {
			position: sticky;
			top: 2rem;
			grid-template-columns: minmax(0, 1fr);
			align-items: stretch;
			border: 0;
			height: auto;
		}
		.public-course:not(.preview) :global(.course-tabs-list [data-slot='tabs-trigger']) {
			width: 100%;
			justify-content: start;
			text-align: start;
			padding: 1rem 1rem;
		}
		.public-course:not(.preview) .course-columns {
			margin-top: 0;
			grid-template-columns: minmax(0, 1fr);
			gap: 2rem;
		}
		.public-course:not(.preview) {
			padding-top: 2rem;
		}
	}
	@media (max-width: 30rem) {
		.deadline-reminder {
			align-items: flex-start;
		}
	}

	.objectives-view {
		font-size: 1rem;
		line-height: 1.65;
	}
	.objectives-view h2 {
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
		font-size: 1.25rem;
		line-height: 1.333;
		font-weight: 600;
		margin-bottom: 1.25rem;
	}
	.objective-rows li {
		display: flex;
		align-items: start;
		gap: 1rem;
		padding: 1.25rem 0;
		border-bottom: 1px solid var(--border);
	}
	.objective-rows li span {
		max-width: var(--reading-measure);
	}
	.objective-rows :global(svg) {
		color: var(--primary);
		width: var(--icon-size);
		margin-block-start: 0.25rem;
		flex-shrink: 0;
	}
	.objective-rows li:first-child {
		padding-top: 0;
	}
	.objective-rows li:last-child {
		padding-bottom: 0;
		border-bottom: 0;
	}

	.section-label {
		display: inline-flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
	}
	.deadline-date :global(svg) {
		width: var(--icon-size);
		height: var(--icon-size);
		margin-block-start: 0.25rem;
		flex-shrink: 0;
	}
	.objectives-view h2 :global(svg) {
		width: var(--icon-size);
		height: var(--icon-size);
		color: var(--primary);
		flex-shrink: 0;
		align-self: flex-start;
		margin-top: 0.25rem;
	}
	.course-panels :global([role='tabpanel']) {
		animation: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		.course-panels[data-navigated='true'] :global(.course-section),
		.course-panels[data-navigated='true'] .objectives-view {
			transition: opacity var(--motion-fast) var(--ease-work);
			@starting-style {
				opacity: 0.65;
			}
		}
	}
</style>
