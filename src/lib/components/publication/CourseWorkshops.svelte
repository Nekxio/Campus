<script lang="ts">
	import { tick } from 'svelte';
	import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import PencilLineIcon from '@lucide/svelte/icons/pencil-line';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import type { PublicationSnapshot } from '#lib/domain/publication.js';
	import type { Resource } from '#lib/domain/contracts.js';
	import { formatLessonDate } from '#lib/teaching/calendar.js';
	import { courseReferenceRowId, type CourseHref, type CourseLinkClick } from './course-navigation.js';
	import {
		buildCourseSupports,
		courseSupportFilters,
		pageCourseSupports,
		type CourseSupportScope,
		type CourseSupportSelection
	} from './course-presentation.js';

	let {
		snapshot,
		courseLinks,
		idPrefix,
		selection,
		onSelectionChange,
		href,
		onCourseLink
	}: {
		snapshot: PublicationSnapshot;
		courseLinks: Resource[];
		idPrefix: string;
		selection: CourseSupportSelection;
		onSelectionChange: (selection: CourseSupportSelection, replace: boolean) => Promise<void>;
		href: CourseHref;
		onCourseLink: CourseLinkClick;
	} = $props();
	const supports = $derived(
		buildCourseSupports(
			courseLinks,
			snapshot.studentContent.exercises,
			snapshot.lessonNotes,
			snapshot.studentContent.referenceDocuments
		)
	);
	const filters = $derived(courseSupportFilters(supports));
	const typeOptions = [
		{ value: 'documents', label: 'Documents' },
		{ value: 'workshops', label: 'Ateliers' }
	] as const;
	const filterGroups = $derived(
		[
			{ label: 'Type', options: filters.hasTypes ? typeOptions : [] },
			{
				label: 'Semestre',
				options: filters.semesters.map((semester) => ({
					value: semester,
					label: semester === 'S1' ? 'Semestre 1' : 'Semestre 2'
				}))
			},
			{
				label: 'Séance',
				options: filters.lessons.map((lesson) => ({
					value: `lesson:${lesson.id}` as const,
					label: `${lesson.label} · ${formatLessonDate(lesson.startsAt)}`
				}))
			}
		].filter((group) => group.options.length > 0)
	);
	const options = $derived(filterGroups.flatMap((group) => [...group.options]));
	const showScope = $derived(supports.length > 1 && options.length > 0);
	const showSearch = $derived(supports.length > 1 || Boolean(selection.query));
	const activeScope = $derived(
		showScope && options.some((option) => option.value === selection.scope) ? selection.scope : 'all'
	);
	const selectedLessonLabel = $derived(
		activeScope.startsWith('lesson:') ? options.find((option) => option.value === activeScope)?.label : undefined
	);
	const results = $derived(pageCourseSupports(supports, { ...selection, scope: activeScope }));
	const hasDocuments = $derived(results.references.length > 0 || results.documents.length > 0);
	const visibleRange = $derived(results.first === results.last ? results.first : `${results.first}–${results.last}`);
	const listId = $derived(`${idPrefix}-support-list`);
	const resultsId = $derived(`${idPrefix}-support-results`);
	let searchInput = $state<HTMLInputElement | null>(null);

	const firstSupportAction = () => document.getElementById(resultsId)?.querySelector<HTMLElement>('a, button');
	const applyFilters = (query: string, scope: CourseSupportScope) => onSelectionChange({ query, scope, page: 1 }, true);
	const chooseScope = (value: string) => {
		const option = options.find((option) => option.value === value);
		void applyFilters(selection.query, option?.value ?? 'all');
	};
	const clearFilters = async () => {
		await applyFilters('', 'all');
		await tick();
		(searchInput ?? firstSupportAction())?.focus();
	};
	const changePage = async (page: number) => {
		await onSelectionChange({ ...selection, page }, false);
		await tick();
		firstSupportAction()?.focus();
	};
	const rowClass =
		'min-h-12 w-full justify-start gap-3 rounded-none px-3 text-left text-base leading-5 focus-visible:ring-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
</script>

<div class="support-catalogue flex min-w-0 flex-col gap-5">
	{#if showSearch}
		<Field.FieldGroup
			class={[
				'grid gap-3',
				{
					'sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]': showScope && !filters.lessons.length,
					'sm:grid-cols-[minmax(0,1fr)_minmax(0,min(50%,24rem))]': showScope && filters.lessons.length
				}
			]}
		>
			<Field.Field class="min-w-0">
				<Field.Label for={`${idPrefix}-support-search`}>Rechercher un support</Field.Label>
				<div class="relative">
					<SearchIcon
						class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
						aria-hidden="true"
					/>
					<Input
						id={`${idPrefix}-support-search`}
						type="search"
						placeholder="Titre ou séance…"
						class="min-h-11 border-border pl-9 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
						bind:ref={searchInput}
						value={selection.query}
						oninput={(event) => applyFilters(event.currentTarget.value, activeScope)}
					/>
				</div>
			</Field.Field>
			{#if showScope}
				<Field.Field class="min-w-0">
					<Field.Label for={`${idPrefix}-support-scope`}>Afficher</Field.Label>
					<NativeSelect.Root
						id={`${idPrefix}-support-scope`}
						class="w-full [&>select]:min-h-11 [&>select]:border-border [&>select]:text-ellipsis [&>select]:focus-visible:outline-2 [&>select]:focus-visible:-outline-offset-2 [&>select]:focus-visible:outline-ring"
						value={activeScope}
						title={selectedLessonLabel}
						onchange={(event) => chooseScope(event.currentTarget.value)}
					>
						<NativeSelect.Option value="all">Tous les supports</NativeSelect.Option>
						{#each filterGroups as group (group.label)}
							<optgroup label={group.label}>
								{#each group.options as option (option.value)}
									<NativeSelect.Option value={option.value}>{option.label}</NativeSelect.Option>
								{/each}
							</optgroup>
						{/each}
					</NativeSelect.Root>
				</Field.Field>
			{/if}
		</Field.FieldGroup>
	{/if}

	{#if results.total || hasDocuments}
		<div
			id={resultsId}
			class={['support-results grid min-w-0 items-start gap-6', { 'with-documents': results.total && hasDocuments }]}
		>
			{#if results.total}
				<section class="flex min-w-0 flex-col gap-3" aria-labelledby={`${listId}-title`}>
					<h3 id={`${listId}-title`} class="text-base font-semibold">Ateliers</h3>
					<ul id={listId} aria-label="Ateliers disponibles" class="divide-y divide-border">
						{#each results.items as support, index (support.id)}
							{@const rowId = `${idPrefix}-exercise-${support.id}`}
							{#if results.hasScheduledWorkshops && !support.lesson && (index === 0 || results.items[index - 1].lesson)}
								<li role="presentation" class="px-3 py-2 text-sm font-medium text-muted-foreground">
									Sans séance associée
								</li>
							{/if}
							<li class="min-w-0">
								<Button
									id={rowId}
									variant="ghost"
									class={rowClass}
									aria-labelledby={`${rowId}-title`}
									aria-describedby={support.lesson ? `${rowId}-lesson` : undefined}
									href={href({ tab: 'supports', exercise: support.id })}
									onclick={onCourseLink}
								>
									<PencilLineIcon class="size-4 text-practice-foreground" aria-hidden="true" />
									<span class="min-w-0 flex-1 wrap-anywhere">
										<span id={`${rowId}-title`}
											>{support.title}{#if support.hasPractice}<span
													class="mt-1 block text-sm font-medium text-practice-foreground"
													>Quiz d’entraînement · non noté</span
												>{/if}</span
										>
										{#if support.lesson}
											<span id={`${rowId}-lesson`} class="mt-1 block text-sm font-normal text-muted-foreground">
												{support.lesson.label} ·
												<time datetime={support.lesson.startsAt}>{formatLessonDate(support.lesson.startsAt)}</time>
											</span>
										{/if}
									</span>
									<ChevronRightIcon class="size-4 text-muted-foreground" aria-hidden="true" />
								</Button>
							</li>
						{/each}
					</ul>
					{#if showSearch}
						<div class="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
							<p role="status" aria-label="Résultats des ateliers" class="text-sm text-muted-foreground tabular-nums">
								{results.total === 1 ? '1 atelier' : `${visibleRange} sur ${results.total}`}
							</p>
							{#if results.pageCount > 1}
								<nav aria-label="Pages des ateliers" class="ml-auto flex flex-wrap gap-2">
									<Button
										variant="outline"
										size="sm"
										class="min-h-11"
										aria-controls={listId}
										disabled={results.page === 1}
										onclick={() => changePage(results.page - 1)}
									>
										<ChevronLeftIcon data-icon="inline-start" aria-hidden="true" /> Précédent
									</Button>
									<Button
										variant="outline"
										size="sm"
										class="min-h-11"
										aria-controls={listId}
										disabled={results.page === results.pageCount}
										onclick={() => changePage(results.page + 1)}
									>
										Suivant <ChevronRightIcon data-icon="inline-end" aria-hidden="true" />
									</Button>
								</nav>
							{/if}
						</div>
					{/if}
				</section>
			{/if}

			{#if hasDocuments}
				<div class="flex min-w-0 flex-col gap-5">
					{#if results.references.length}
						<section class="flex min-w-0 flex-col gap-3" aria-labelledby={`${listId}-references-title`}>
							<h3 id={`${listId}-references-title`} class="text-base font-semibold">Cas et données</h3>
							<ul class="divide-y divide-border">
								{#each results.references as reference (reference.id)}
									<li class="min-w-0">
										<Button
											id={courseReferenceRowId(idPrefix, reference.id)}
											variant="ghost"
											class={rowClass}
											href={href({ tab: 'supports', document: reference.id }, { documentOrigin: 'supports' })}
											onclick={onCourseLink}
										>
											<FileTextIcon data-icon="inline-start" class="text-primary" aria-hidden="true" />
											<span class="min-w-0 flex-1 wrap-anywhere">{reference.title}</span>
											<ChevronRightIcon data-icon="inline-end" class="text-muted-foreground" aria-hidden="true" />
										</Button>
									</li>
								{/each}
							</ul>
						</section>
					{/if}
					{#if results.documents.length}
						<section class="flex min-w-0 flex-col gap-3" aria-labelledby={`${listId}-documents-title`}>
							<h3 id={`${listId}-documents-title`} class="text-base font-semibold">Documents</h3>
							<ul class="divide-y divide-border">
								{#each results.documents as resource (resource.id)}
									<li class="min-w-0">
										<Button
											variant="ghost"
											class={rowClass}
											href={resource.url}
											target="_blank"
											rel="noopener noreferrer"
										>
											<FileTextIcon data-icon="inline-start" class="text-primary" aria-hidden="true" />
											<span class="min-w-0 flex-1 wrap-anywhere">{resource.title}</span>
											<ArrowUpRightIcon data-icon="inline-end" class="text-muted-foreground" aria-hidden="true" />
											<span class="sr-only">· lien externe, nouvel onglet</span>
										</Button>
									</li>
								{/each}
							</ul>
						</section>
					{/if}
				</div>
			{/if}
		</div>
	{:else}
		<div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
			<p role="status" class="text-sm text-muted-foreground">
				{#if supports.length}
					Aucun support trouvé.
				{:else}
					Aucun support de cours pour le moment.
				{/if}
			</p>
			{#if supports.length}<Button variant="outline" size="sm" class="min-h-11" onclick={clearFilters}
					>Effacer les filtres</Button
				>{/if}
		</div>
	{/if}
</div>

<style>
	.support-catalogue {
		container: support-catalogue / inline-size;
	}

	@container support-catalogue (min-width: 44rem) {
		.support-results.with-documents {
			grid-template-columns: minmax(0, 1fr) minmax(15rem, 0.65fr);
		}
	}
</style>
