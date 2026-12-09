<script lang="ts">
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import WorkSurface from '#lib/components/shared/WorkSurface.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import CourseMarkdown from './CourseMarkdown.svelte';
	import type { CourseHref, CourseLinkClick } from './course-navigation.js';
	import type { CourseReferenceDocumentData } from './course-presentation.js';
	import { parseCourseMarkdown, parseInlineExerciseText } from './exercise-instructions.js';

	let {
		reference,
		idPrefix,
		documentOrigin,
		returnLink,
		href,
		onCourseLink,
		anchorId,
		resolveLink,
		showHeading = true
	}: {
		reference: CourseReferenceDocumentData;
		idPrefix: string;
		documentOrigin?: string;
		returnLink: { url: string; label: string };
		href: CourseHref;
		onCourseLink: CourseLinkClick;
		anchorId: (anchor: string) => string;
		resolveLink: (link: string) => string | undefined;
		showHeading?: boolean;
	} = $props();

	const sections = $derived(
		reference.sections.map(({ id, markdown, collapsed }) => {
			const document = parseCourseMarkdown(markdown);
			const heading = document[0];
			if (heading?.kind !== 'heading') return { id, title: id, collapsed, document };

			const title = parseInlineExerciseText(heading.text)
				.map(({ text }) => text)
				.join('');
			document[0] = { ...heading, anchor: id };
			return { id, title, collapsed, document, body: document.slice(1) };
		})
	);
</script>

{#if showHeading}
	<Button variant="ghost" class="min-h-11 w-fit px-0" href={returnLink.url} onclick={onCourseLink}>
		<ArrowLeftIcon data-icon="inline-start" aria-hidden="true" />
		{returnLink.label}
	</Button>
{/if}

<WorkSurface element="div" padding={false} class="course-detail flex min-w-0 flex-col gap-6">
	{#if showHeading}
		<h3 id={`${idPrefix}-reference-title`} tabindex="-1" class="panel-title wrap-anywhere">{reference.title}</h3>
	{/if}
	{#if sections.length > 1}
		<nav aria-label="Dans ce document" class="flex flex-wrap gap-x-4 border-b">
			{#each sections as section (section.id)}
				<Button
					variant="link"
					href={href({ tab: 'supports', document: reference.id, anchor: section.id }, { documentOrigin })}
					onclick={onCourseLink}
					class="min-h-11 max-w-full px-0 text-left wrap-anywhere whitespace-normal underline underline-offset-4"
					>{section.title}</Button
				>
			{/each}
		</nav>
	{/if}
	{#each sections as section (`${reference.id}:${section.id}`)}
		{#if section.collapsed}
			<details class="group min-w-0 rounded-lg border px-4">
				<summary class="block min-h-11 cursor-pointer py-3 focus-visible:outline-2 focus-visible:outline-ring">
					<h4 id={anchorId(section.id)} tabindex="-1" class="flex items-center justify-between gap-3 font-semibold">
						<span class="min-w-0 wrap-anywhere">{section.title}</span>
						<ChevronDownIcon class="size-4 shrink-0 text-muted-foreground group-open:rotate-180" aria-hidden="true" />
					</h4>
				</summary>
				<div class="pb-4">
					<CourseMarkdown
						document={section.body ?? section.document}
						headingLevel={5}
						{anchorId}
						{resolveLink}
						{onCourseLink}
					/>
				</div>
			</details>
		{:else}
			{#if !section.body}<h4 id={anchorId(section.id)} tabindex="-1" class="font-semibold">{section.title}</h4>{/if}
			<CourseMarkdown document={section.document} headingLevel={4} {anchorId} {resolveLink} {onCourseLink} />
		{/if}
	{/each}
</WorkSurface>

<style>
	[id][tabindex='-1'] {
		scroll-margin-block-start: 1.5rem;
	}

	/* Anchor navigation focuses headings as soon as their disclosure opens. */
	details[open]::details-content {
		transition: none;
	}

	summary::-webkit-details-marker {
		display: none;
	}
</style>
