<script lang="ts">
	import type { Snippet } from 'svelte';
	import CopyButton from './CopyButton.svelte';

	let {
		label,
		language,
		value,
		copyLabel = 'Copier le code',
		children
	}: { label: string; language?: string; value?: string; copyLabel?: string; children: Snippet } = $props();
	let pre: HTMLPreElement;
	let code: HTMLElement;
	function selectCode() {
		pre.focus();
		const selection = window.getSelection();
		const range = document.createRange();
		range.selectNodeContents(code);
		selection?.removeAllRanges();
		selection?.addRange(range);
	}
</script>

<div class="code-block">
	{#if language || value !== undefined}
		<div class="code-header">
			<span class="code-language">{language ?? 'Code'}</span>
			{#if value !== undefined}
				<CopyButton
					{value}
					size="icon"
					label={copyLabel}
					success="Code copié"
					selectFallback={selectCode}
					failure="Copie impossible. Utilisez la commande Copier sur le code sélectionné."
				/>
			{/if}
		</div>
	{/if}
	<!-- Scrollable source text must be reachable without a pointer. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<pre bind:this={pre} tabindex="0" role="region" aria-label={label}><code bind:this={code}>{@render children()}</code
		></pre>
</div>

<style>
	.code-block {
		min-width: 0;
		overflow: hidden;
		border: 1px solid var(--border);
		border-radius: var(--radius-control);
		background: var(--background);
	}
	.code-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		border-bottom: 1px solid var(--border);
		padding: 0.25rem 0.5rem 0.25rem 1rem;
	}
	.code-language {
		min-width: 0;
		overflow-wrap: anywhere;
		color: var(--muted-foreground);
		font-size: 0.75rem;
		font-weight: 500;
	}
	.code-header :global([role='alert']) {
		padding: 0.5rem 1rem 0;
		color: var(--destructive);
		font-size: 0.875rem;
	}
	pre {
		max-width: 100%;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		padding: 1rem;
		font-family: var(--font-mono);
		font-size: 0.875rem;
		line-height: 1.7;
	}
	pre:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: -2px;
	}
</style>
