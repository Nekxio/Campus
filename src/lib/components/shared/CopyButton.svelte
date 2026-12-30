<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import { Button, type ButtonSize, type ButtonVariant } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let {
		value,
		label = 'Copier',
		success = 'Copié',
		accessibleLabel,
		href = false,
		failure,
		selectFallback,
		variant = 'ghost',
		size = 'default',
		disabled = false,
		class: className,
		children
	}: {
		value: string;
		label?: string;
		success?: string;
		accessibleLabel?: string;
		href?: boolean;
		failure: string;
		selectFallback?: () => void;
		variant?: ButtonVariant;
		size?: ButtonSize;
		disabled?: boolean;
		class?: string;
		children?: Snippet;
	} = $props();

	let ready = $state(false);
	let pending = $state(false);
	let leftButton = false;
	let result = $state<{ source: string; failed: boolean }>();
	let field = $state<HTMLInputElement | null>(null);
	let timer: ReturnType<typeof setTimeout>;
	const copied = $derived(result?.source === value && !result.failed);
	const failed = $derived(result?.source === value && result.failed);

	let fallback = $state<string>();
	const clear = () => {
		clearTimeout(timer);
		result = undefined;
		fallback = undefined;
	};
	onMount(() => {
		ready = true;
		return () => {
			ready = false;
			clear();
		};
	});

	async function copy(event: MouseEvent) {
		if (pending) return;
		const button = event.currentTarget;
		const source = value;
		clearTimeout(timer);
		result = undefined;
		leftButton = false;
		pending = true;
		try {
			await navigator.clipboard.writeText(href ? new URL(source, window.location.href).href : source);
			if (!ready || value !== source) return;
			if (!leftButton) result = { source, failed: false };
			timer = setTimeout(clear, 2000);
		} catch {
			if (!ready || value !== source) return;
			result = { source, failed: true };
			fallback = source;
			await tick();
			if (document.activeElement === button) {
				field?.focus();
				field?.select();
				selectFallback?.();
			}
		} finally {
			pending = false;
		}
	}
</script>

<Button
	{variant}
	{size}
	class={className}
	data-copy
	disabled={disabled || !ready}
	aria-busy={pending}
	aria-disabled={pending || undefined}
	aria-label={copied ? success : (accessibleLabel ?? label)}
	title={size === 'icon' ? (copied ? success : (accessibleLabel ?? label)) : undefined}
	onclick={copy}
	onblur={() => {
		leftButton = true;
		// Blur precedes the neighbouring click. Keep the retry space until its timer expires.
		if (copied) result = undefined;
	}}
>
	<span class="grid size-[var(--icon-size)] shrink-0 place-items-center">
		{#if copied}<CheckIcon aria-hidden="true" data-icon="inline-start" />
		{:else if children}{@render children()}
		{:else}<CopyIcon aria-hidden="true" data-icon="inline-start" />{/if}
	</span>
	{#if size !== 'icon'}<span class="copy-label" data-label={label}><span>{copied ? success : label}</span></span>{/if}
</Button>
{#if fallback === value}
	<!-- Keep the retry target in place even if the pointer clicks twice. -->
	<span role="alert" class={['basis-full text-sm wrap-anywhere text-destructive', { invisible: !failed }]}
		>{failure}</span
	>
{/if}
<span role="status" class="sr-only">{copied ? success : ''}</span>
{#if href && !selectFallback && fallback === value}
	<Input readonly aria-label="Lien à copier" bind:ref={field} value={new URL(value, window.location.href).href} />
{/if}

<style>
	.copy-label {
		display: grid;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.copy-label::before {
		content: attr(data-label);
		visibility: hidden;
	}
	.copy-label::before,
	.copy-label span {
		grid-area: 1/1;
		align-self: center;
	}
</style>
