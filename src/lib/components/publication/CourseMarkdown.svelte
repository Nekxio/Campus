<script lang="ts">
	import type { Snippet } from 'svelte';
	import CourseCode from './CourseCode.svelte';
	import CourseMarkdownTable from './CourseMarkdownTable.svelte';
	import { parseCourseMarkdown, parseInlineExerciseText, type CourseBlock } from './exercise-instructions.js';
	import type { CourseLinkClick } from './course-navigation.js';

	let {
		text = '',
		document,
		headingLevel = 4,
		compact = false,
		anchorId,
		resolveLink,
		onCourseLink,
		afterSection
	}: {
		text?: string;
		document?: CourseBlock[];
		headingLevel?: number;
		compact?: boolean;
		anchorId?: (anchor: string) => string;
		resolveLink?: (link: string) => string | undefined;
		onCourseLink?: CourseLinkClick;
		afterSection?: Snippet<[string]>;
	} = $props();
	const blocks = $derived(document ?? parseCourseMarkdown(text));
	const shallowestHeading = $derived(
		blocks.reduce((level, block) => (block.kind === 'heading' ? Math.min(level, block.level) : level), 6)
	);
	const sectionEnds = $derived.by(() => {
		const open: { level: number; anchor: string }[] = [];
		const endings: string[][] = [];
		blocks.forEach((block, index) => {
			if (block.kind !== 'heading') return;
			while (open.length && open.at(-1)!.level >= block.level) {
				(endings[index - 1] ??= []).push(open.pop()!.anchor);
			}
			if (block.anchor) open.push({ level: block.level, anchor: block.anchor });
		});
		if (open.length) endings[blocks.length - 1] = open.reverse().map(({ anchor }) => anchor);
		return endings;
	});
	const tableTitles = $derived.by(() => {
		let title: string | undefined;
		return blocks.map((block) => {
			if (block.kind === 'heading')
				title = parseInlineExerciseText(block.text)
					.map((part) => part.text)
					.join('');
			return title;
		});
	});
</script>

{#snippet inlineParts(text: string, linked = false)}
	{#each parseInlineExerciseText(text) as part, index (index)}{#if part.kind === 'code'}<code>{part.text}</code
			>{:else if part.kind === 'strong'}<strong>{@render inlineParts(part.text, linked)}</strong
			>{:else if part.kind === 'link' && !linked}<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
			<a href={part.href} target="_blank" rel="noreferrer"
				>{@render inlineParts(part.text, true)}<span class="sr-only"> · lien externe, nouvel onglet</span></a
			>{:else if part.kind === 'reference' && !linked}
			{@const href = resolveLink?.(part.href)}
			{#if href}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a {href} onclick={onCourseLink}>{@render inlineParts(part.text, true)}</a>
			{:else}{@render inlineParts(part.text, true)}{/if}
		{:else}{part.text}{/if}{/each}
{/snippet}

{#snippet inline(text: string)}
	{@render inlineParts(text)}
{/snippet}

<div class={['course-markdown flex min-w-0 flex-col', compact ? 'compact gap-2' : 'gap-4']}>
	{#each blocks as block, index (index)}
		{#if block.kind === 'spacing'}{block.text}{:else if block.kind === 'heading'}
			<svelte:element
				this={`h${Math.min(6, headingLevel + block.level - shallowestHeading)}`}
				id={block.anchor && anchorId?.(block.anchor)}
				tabindex={block.anchor && anchorId ? -1 : undefined}
				class="markdown-heading"
			>
				{@render inline(block.text)}
			</svelte:element>
		{:else if block.kind === 'list'}
			<svelte:element
				this={block.ordered ? 'ol' : 'ul'}
				start={block.ordered ? block.start : undefined}
				class="markdown-list"
			>
				{#each block.items as item, itemIndex (itemIndex)}
					<li>{@render inline(item)}</li>
				{/each}
			</svelte:element>
		{:else if block.kind === 'table'}
			<CourseMarkdownTable table={block} title={tableTitles[index]} {inline} />
		{:else if block.kind === 'code' || block.kind === 'code-group'}
			<CourseCode {block} />
		{:else}
			<p class="whitespace-pre-wrap">{@render inline(block.text)}</p>
		{/if}
		{#if afterSection}
			{#each sectionEnds[index] ?? [] as anchor (anchor)}
				{@render afterSection(anchor)}
			{/each}
		{/if}
	{/each}
</div>

<style>
	.course-markdown {
		line-height: 1.65;
		overflow-wrap: anywhere;
	}
	p,
	.markdown-list,
	.markdown-heading {
		max-width: var(--reading-measure);
	}
	strong {
		font-weight: 600;
	}
	.markdown-heading {
		margin-block-end: -0.5rem;
		color: var(--foreground);
		font-size: 1rem;
		font-weight: 600;
		line-height: 1.5;
		scroll-margin-block-start: 1.5rem;
	}
	.markdown-heading:not(:first-child) {
		margin-block-start: 0.5rem;
	}
	.markdown-list {
		padding-inline-start: 1.5rem;
		list-style-type: disc;
	}
	ol.markdown-list {
		list-style-type: decimal;
	}
	.markdown-list li + li {
		margin-block-start: 0.5rem;
	}
	.compact .markdown-heading {
		margin-block-end: 0;
		font-size: inherit;
	}
	.compact .markdown-list li + li {
		margin-block-start: 0.25rem;
	}
	a {
		color: var(--primary);
		text-decoration: underline;
		text-underline-offset: 0.18em;
	}
	a:focus-visible {
		border-radius: var(--radius-sm);
		outline: 2px solid var(--ring);
		outline-offset: 2px;
	}
	code {
		border-radius: var(--radius-control);
		background: var(--muted);
		padding: 0.125rem 0.25rem;
		font-family: var(--font-mono);
		font-size: 0.9em;
	}
</style>
