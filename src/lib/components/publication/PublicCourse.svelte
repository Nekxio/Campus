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
	import QuizEmailSignupDialog from '#lib/components/quizzes/QuizEmailSignupDialog.svelte';
	import { publicationSections, type PublicModuleData } from '#lib/domain/publication.js';
	let {
		data,
		quizEmail,
		preview = false,
		navigation = 'tabs',
		activeSection = $bindable()
	}: {
		data: PublicModuleData;
		quizEmail?: { classId: string; enabled: boolean; domain?: string } | null;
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
					{ id: 'objectives', label: 'Objectifs du cours' } as const,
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
		ressources: LinkIcon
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
	const focusTarget = async (ids: (string | undefined)[], block: ScrollLogicalPosition = 'start') => {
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
			target.scrollIntoView({ block, behavior: 'instant' });
			return;
		}
	};
	const focusSection = (tab: string) => focusTarget([`${idPrefix}-${tab}`]);
	const view = $derived({
		tab: selectedSection.id,
		exercise: selectedSection.id === 'supports' ? location.exercise : undefined,
		document: selectedSection.id === 'supports' ? location.document : undefined,
		dossier: selectedSection.id === 'dossiers' ? location.dossier : undefined,
		section: selectedSection.id === 'dossiers' ? location.section : undefined,
		anchor: location.anchor
	});
	type View = typeof view;
	const exactTarget = ({ exercise, document, dossier, section, anchor }: View): string | undefined => {
		if (anchor) return anchor === referenceReturnAnchor ? anchor : anchorId(anchor);
		if (exercise) return `${idPrefix}-exercise-title`;
		if (document) return `${idPrefix}-reference-title`;
		return dossier ? `${idPrefix}-dossier-${section ?? 'title'}` : undefined;
	};
	// A native fragment can change while SvelteKit loads the initial reader.
	const nativeAnchor = () =>
		!preview && window.location.hash !== currentUrl.hash
			? courseLocation(new URL(window.location.href)).anchor
			: undefined;
	const returnTarget = (previous?: View): string | undefined => {
		if (previous?.exercise) return `${idPrefix}-exercise-${previous.exercise}`;
		if (previous?.document) return courseReferenceRowId(idPrefix, previous.document);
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
			const initialAnchor = previous ? undefined : nativeAnchor();
			const target = exactTarget(
				initialAnchor && initialAnchor !== idPrefix ? { ...next, anchor: initialAnchor } : next
			);
			if (target || focusRequested || (previous && exactTarget(previous))) {
				const returning = previous?.tab === next.tab && !target ? returnTarget(previous) : undefined;
				const closingSupport =
					previous?.tab === 'supports' &&
					next.tab === 'supports' &&
					(previous.exercise || previous.document) &&
					!next.exercise &&
					!next.document;
				void focusTarget(
					[target, returning, `${idPrefix}-${next.tab}-title`, `${idPrefix}-${next.tab}`],
					closingSupport ? 'nearest' : 'start'
				);
			}
		});
	});
	const navigateWithFocus = (path: string) => {
		focusPath = path;
		void navigate(path);
	};
	const focusSupport = (event: Event) => {
		event.preventDefault();
		void focusTarget([
			exactTarget({ ...view, anchor: nativeAnchor() ?? view.anchor }),
			`${idPrefix}-${view.document ? 'reference' : 'exercise'}-title`
		]);
	};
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
			void focusTarget([exactTarget(view), `${idPrefix}-${selectedSection.id}-title`]);
			return;
		}
		if (courseLocation(destination, previewPrefix).tab !== selectedSection.id) hasNavigated = true;
		navigateWithFocus(path);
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
			(location.dossier || location.exercise || location.document || location.anchor) &&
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
			<h2 id={`${idPrefix}-objectives-title`} tabindex="-1"><TargetIcon aria-hidden="true" />Objectifs du cours</h2>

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
			onlySection={sectionId}
			{course}
			{references}
			{location}
			{href}
			{anchorId}
			{onCourseLink}
			{updateSupports}
			showSupportPanel={hydrated}
			onSupportOpenAutoFocus={focusSupport}
			onSupportClose={navigateWithFocus}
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

{#snippet deadlineReminder()}
	{#if railDeadline && !(location.dossier === railDossier?.id && location.section === 'remise')}
		<section
			class={['deadline-reminder', { upcoming: upcomingDeadline }]}
			aria-label={upcomingDeadline ? 'Prochaine échéance' : 'Dernière échéance'}
		>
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
{/snippet}

{#snippet content()}
	<svelte:element
		this={preview ? 'section' : 'main'}
		id={idPrefix}
		tabindex="-1"
		class={['public-course mx-auto', { preview }]}
	>
		<header class="course-introduction">
			{#if !preview}
				<div class="course-utilities">
					{#if data.classPath}
						<Button href={data.classPath} variant="ghost" class="-ml-2 min-h-11 px-2 text-muted-foreground">
							<ArrowLeftIcon aria-hidden="true" />Retour à la classe
						</Button>
					{/if}
					<CopyLink href={coursePath(currentUrl)} accessibleLabel="Copier le lien de cette page" />
				</div>
			{/if}
			{#snippet dossierLinks()}
				{#each course.dossiers as dossier (dossier.id)}
					<Button
						href={href({ tab: 'dossiers', dossier: dossier.id, section: 'consignes' })}
						onclick={onCourseLink}
						variant={preview ? 'link' : 'ghost'}
						class={preview ? 'min-h-11 px-0 underline underline-offset-4' : 'min-h-11 px-2'}
					>
						{#if !preview}<FileTextIcon aria-hidden="true" data-icon="inline-start" />{/if}
						Ouvrir {dossier.semester ? `le ${dossier.shortTitle}` : dossier.title}
					</Button>
				{/each}
			{/snippet}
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
				{#if preview && course.dossiers.length}
					<div class="flex flex-wrap gap-x-5">{@render dossierLinks()}</div>
				{/if}
			</div>
			{#if !preview && course.dossiers.length}
				<div class="course-utilities course-dossiers">{@render dossierLinks()}</div>
			{/if}
		</header>

		{#if invalidDestination}
			<div class="mb-3 text-sm text-muted-foreground">
				<p>Ce lien ne mène plus à une fiche du cours.</p>
				<Button
					href={href({ tab: courseSections[0].id })}
					onclick={onCourseLink}
					variant="link"
					class="min-h-11 px-0 underline underline-offset-4">Retour à l’accueil du cours</Button
				>
			</div>
		{/if}
		{#if externalNavigation}
			{@render deadlineReminder()}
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
								<Sheet.Description class="sr-only">Rubriques disponibles dans ce cours.</Sheet.Description>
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
				{@render deadlineReminder()}
				<div class="student-tabs min-w-0">{@render courseLayout()}</div>
			{:else}
				<Tabs.Root
					activationMode="manual"
					bind:value={() => selectedSection.id, changeSection}
					orientation={wideReader.current && !preview ? 'vertical' : 'horizontal'}
					class="student-tabs min-w-0 gap-0"
				>
					<div class="reader-index">
						<p class="reader-index-title">Dans ce cours</p>
						<Tabs.List class="course-tabs-list" aria-label="Contenu du cours">
							{#each courseSections as section (section.id)}
								{@const Icon = sectionIcons[section.id]}
								<Tabs.Trigger value={section.id} class="min-h-11 whitespace-normal"
									><Icon data-icon="inline-start" aria-hidden="true" />{section.label}</Tabs.Trigger
								>
							{/each}
						</Tabs.List>
						{@render deadlineReminder()}
					</div>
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
		<PublicHeader mainId={idPrefix} className={data.snapshot.className} academicYear={data.snapshot.academicYear}>
			{#snippet actions()}
				<CourseSearch snapshot={data.snapshot} {href} {onCourseLink} />
			{/snippet}
		</PublicHeader>
		{@render content()}
		<LegalFooter action={quizEmail ? quizEmailSignup : undefined} />
	</div>
{/if}

{#snippet quizEmailSignup()}
	{#if quizEmail}
		<QuizEmailSignupDialog {...quizEmail} />
	{/if}
{/snippet}

<style>
	.public-course {
		container: course / inline-size;
		width: min(100%, 84rem);
		padding: clamp(0.75rem, 2.8vw, 2.5rem) max(clamp(1.15rem, 4vw, 4rem), env(safe-area-inset-left))
			max(4rem, env(safe-area-inset-bottom));
		overflow-wrap: anywhere;
	}
	.course-introduction {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
		gap: 0.75rem 1rem;
		padding-bottom: clamp(1.15rem, 2.4vw, 2rem);
		margin-bottom: clamp(1.2rem, 2.5vw, 2.25rem);
		border-bottom: 1px solid var(--border);
	}
	.course-heading,
	.course-utilities {
		min-width: 0;
	}
	.course-title {
		font: 500 clamp(2rem, 3.65vw, 3.65rem)/1.08 var(--font-editorial);
		letter-spacing: -0.035em;
		text-wrap: balance;
	}
	.course-heading > p {
		margin-top: 0.7rem;
	}
	.course-description {
		max-width: 62ch;
		font: 400 clamp(1rem, 1.22vw, 1.1rem)/1.5 var(--font-ui, Inter, sans-serif);
		text-wrap: pretty;
	}
	.course-utilities {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: start;
		gap: 0.25rem;
	}
	.course-dossiers {
		justify-content: flex-start;
	}
	.course-utilities :global([data-slot='button']) {
		justify-content: flex-start;
		text-align: start;
	}
	.deadline-reminder {
		display: grid;
		align-content: start;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 0.3rem;
		border-top: 1px solid var(--border);
		padding-top: 1rem;
		margin-top: 1rem;
		font-size: 0.875rem;
	}
	.deadline-reminder.upcoming {
		background: var(--deadline);
		color: var(--deadline-foreground);
		border: 0;
		border-radius: var(--radius-container);
		padding: 0.85rem 1rem;
	}
	.deadline-date {
		font: 650 1rem/1.35 var(--font-ui, Inter, sans-serif);
		font-variant-numeric: lining-nums tabular-nums;
	}
	.deadline-date :global(svg) {
		display: inline-block;
		width: 1.125rem;
		height: 1.125rem;
		margin-inline-end: 0.4rem;
		vertical-align: text-bottom;
	}
	.deadline-detail {
		margin-top: 0.35rem;
		color: var(--muted-foreground);
	}
	.upcoming .deadline-detail,
	.upcoming :global(a[data-slot='button']) {
		color: inherit;
	}
	.deadline-reminder :global(a) {
		width: 100%;
		padding-inline: 0;
		color: var(--primary);
		justify-content: flex-start;
		max-width: 100%;
		height: auto;
		white-space: normal;
		text-align: start;
	}
	.course-columns,
	.course-panels {
		min-width: 0;
	}
	.course-columns {
		max-width: 72ch;
		width: 100%;
	}
	.course-panels {
		border: 0;
		background: transparent;
		padding: 0;
	}
	.reader-index-title {
		margin: 0 0 0.65rem;
		font-weight: 650;
		font-size: 0.97rem;
	}
	.reader-index {
		min-width: 0;
	}
	.reader-index :global(.course-tabs-list) {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		width: 100%;
		height: auto;
		gap: 0.12rem;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: none;
	}
	.reader-index :global([data-slot='tabs-trigger']) {
		display: flex;
		align-items: center;
		justify-content: flex-start;
		align-self: stretch;
		width: 100%;
		min-height: 44px;
		height: auto;
		flex: none;
		padding: 0.55rem 0.65rem;
		text-align: start;
		font-size: 0.9rem;
		font-weight: 480;
		line-height: 1.35;
		border: 0;
		border-radius: var(--radius-control);
		box-shadow: none;
		background: transparent;
		color: var(--muted-foreground);
		touch-action: manipulation;
	}
	.reader-index :global([data-slot='tabs-trigger'][data-state='active']),
	.reader-index :global([data-slot='tabs-trigger'][data-active]) {
		background: var(--accent);
		color: var(--accent-foreground);
		font-weight: 650;
	}
	.reader-index :global([data-slot='tabs-trigger']:hover) {
		color: var(--foreground);
		background: var(--muted);
	}
	.reader-index :global([data-slot='tabs-trigger'] svg) {
		width: 1rem;
		height: 1rem;
		color: var(--muted-foreground);
	}
	@media (max-width: 39.99rem) {
		.course-utilities {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
		}
		.course-utilities :global([data-slot='button']) {
			width: 100%;
			justify-content: center;
			margin-inline-start: 0;
			text-align: center;
		}
		.course-utilities:not(.course-dossiers) :global([data-slot='button']) {
			border: 1px solid var(--border);
		}
	}
	.course-utilities :global(svg) {
		flex: none;
	}
	.public-course :global(.student-tabs[data-slot='tabs']) {
		display: grid;
		grid-template-columns: minmax(12rem, 18rem) minmax(0, 1fr);
		gap: clamp(2rem, 5vw, 5rem);
		align-items: start;
	}
	@media (min-width: 64rem) {
		.public-course:not(.preview) {
			padding-top: 1rem;
		}
		.compact-course-navigation {
			display: none;
		}
		.reader-index {
			position: sticky;
			top: 1.5rem;
			max-height: calc(100dvh - 3rem);
			overflow: auto;
			overscroll-behavior: contain;
		}
	}
	.preview {
		width: 100%;
		padding: 0;
	}
	.preview .course-introduction {
		display: block;
	}
	.preview .course-title {
		font-size: clamp(1.8rem, 3vw, 2.8rem);
	}
	.preview .deadline-reminder {
		margin: 0 0 1.3rem;
	}
	.preview .deadline-reminder:not(.upcoming) {
		border: 0;
		padding-top: 0;
	}
	:global(.course-sections-sheet) {
		padding-bottom: env(safe-area-inset-bottom, 0px);
	}
	.section-label {
		display: inline-flex;
		overflow-wrap: anywhere;
		align-items: center;
		gap: 0.7rem;
		min-width: 0;
	}
	.section-label :global(svg) {
		width: 1rem;
		height: 1rem;
		flex-shrink: 0;
	}
	.objectives-view {
		font-size: 1.05rem;
		line-height: 1.65;
	}
	.objectives-view h2 {
		font: 565 clamp(1.7rem, 2.6vw, 2.6rem)/1.13 var(--font-display, var(--font-ui));
		margin-bottom: 1.25rem;
	}
	.objectives-view h2 :global(svg) {
		display: none;
	}
	.objective-rows li {
		display: flex;
		align-items: baseline;
		gap: 0.7rem;
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--border);
	}
	.objective-rows :global(svg) {
		width: 1rem;
		height: 1rem;
		flex-shrink: 0;
		color: var(--primary);
	}
	.objective-rows li span {
		max-width: 65ch;
	}
	.course-panels :global([role='tabpanel']) {
		animation: none;
	}
	@media (max-width: 63.99rem) {
		.deadline-reminder {
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
			gap: 0.3rem 0.8rem;
			margin: 0 0 1rem;
			padding: 0.65rem 0;
			border-top: 0;
			border-bottom: 1px solid var(--border);
		}
		.compact-course-navigation {
			margin: 0.5rem 0 1.25rem;
		}
		.course-columns {
			margin-top: 1rem;
		}
	}
	@media (max-width: 46rem) {
		.course-introduction {
			padding-bottom: 0;
			margin-bottom: 1rem;
			border: 0;
		}
		.course-description {
			line-height: 1.4;
		}
	}
	@container course (width < 12rem) {
		.course-title.page-title {
			margin-inline-end: min(0px, max(5vw, env(safe-area-inset-right, 0px)) - 1.15rem);
		}
	}
	@media (max-width: 27rem) {
		.deadline-reminder {
			grid-template-columns: 1fr;
			gap: 0;
		}
		.deadline-reminder :global(a) {
			min-height: 44px;
			font-size: 0.84rem;
		}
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

	.reader-index :global([data-slot='tabs-trigger'][data-active] svg) {
		color: var(--primary);
	}
</style>
