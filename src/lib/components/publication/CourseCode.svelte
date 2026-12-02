<script lang="ts">
	import CodeBlock from '#lib/components/shared/CodeBlock.svelte';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import type { CourseCodeGroup, CourseCodePart } from './exercise-instructions.js';

	let {
		block,
		label = 'Exemple de code',
		languageLabel
	}: { block: CourseCodePart | CourseCodeGroup; label?: string; languageLabel?: string } = $props();

	const languageNames: Record<string, string> = { html: 'HTML', css: 'CSS', javascript: 'JavaScript' };
	const tabName = (part: CourseCodePart, layout: CourseCodeGroup['layout'], complete: boolean) =>
		layout === 'files' ? part.filename : complete ? 'Fichier complet' : languageNames[part.language];
</script>

{#snippet code(part: CourseCodePart, title: string, complete = false)}
	<CodeBlock {label} language={title} value={part.code} copyLabel={complete ? 'Copier le fichier complet' : undefined}>
		{#each part.tokens as token, index (index)}<span
				style:color={token.kind === 'plain' ? undefined : `var(--syntax-${token.kind})`}>{token.text}</span
			>{/each}
	</CodeBlock>
{/snippet}

{#if block.kind === 'code-group'}
	{@const { panels, layout } = block}
	{#key panels.map((part) => part.filename ?? part.language).join('|')}
		<Tabs.Root value="0" activationMode="manual" class="min-w-0 gap-2">
			<Tabs.List
				aria-label={layout === 'files' ? 'Fichiers de code' : 'Vues du code'}
				variant="line"
				class="w-full min-w-0 flex-wrap justify-start gap-x-1"
			>
				{#each panels as part, index (index)}
					<Tabs.Trigger
						value={String(index)}
						class="min-h-11 max-w-full min-w-0 flex-none px-1.5 text-left [overflow-wrap:anywhere] whitespace-normal"
					>
						{tabName(part, layout, index === panels.length - 1)}
					</Tabs.Trigger>
				{/each}
			</Tabs.List>
			{#each panels as part, index (index)}
				{@const complete = layout === 'html' && index === panels.length - 1}
				<Tabs.Content value={String(index)} class="min-w-0">
					{@const title = layout === 'html' && index === 0 ? 'Structure HTML' : tabName(part, layout, complete)}
					{@render code(part, title ?? 'Code', complete)}
				</Tabs.Content>
			{/each}
		</Tabs.Root>
	{/key}
{:else}
	{@render code(block, languageLabel ?? block.filename ?? (block.language ? `Code · ${block.language}` : 'Code'))}
{/if}
