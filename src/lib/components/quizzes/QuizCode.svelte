<script lang="ts">
	import CodeBlock from '#lib/components/shared/CodeBlock.svelte';
	import {
		createCourseCodePart,
		parseExerciseInstructions,
		type CourseCodePart
	} from '#lib/components/publication/exercise-instructions.js';

	let { text, language, label }: { text: string; language?: string; label?: string } = $props();

	// Preserve prose verbatim except for explicit inline and fenced code.
	// Quiz content must never introduce links, HTML, or copy controls during the exam.
	const parts = $derived(label ? [] : parseExerciseInstructions(text));
</script>

{#snippet tokens(block: CourseCodePart)}
	{#each block.tokens as token, index (index)}<span
			style:color={token.kind === 'plain' ? undefined : `var(--syntax-${token.kind})`}>{token.text}</span
		>{/each}
{/snippet}

{#if label}
	<CodeBlock {label} language={language || undefined}>
		{@render tokens(createCourseCodePart(text, language ?? ''))}
	</CodeBlock>
{:else}
	{#each parts as part, index (index)}{#if part.kind === 'code'}<code class="fenced">{@render tokens(part)}</code
			>{:else}{#each part.text.split(/(?<!`)`([^`\r\n]+)`(?!`)/u) as fragment, i (i)}{#if i % 2}<code>{fragment}</code
					>{:else}{fragment}{/if}{/each}{/if}{/each}
{/if}

<style>
	code {
		font-family: var(--font-mono);
		font-size: 0.94em;
		font-weight: 500;
		letter-spacing: normal;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		padding: 0.04em 0.22em;
		border-radius: 0.2em;
		background-color: var(--muted);
	}
	code.fenced {
		display: block;
		font-size: 0.95rem;
		padding: 0.75rem;
		line-height: 1.65;
		background: var(--background);
	}
</style>
