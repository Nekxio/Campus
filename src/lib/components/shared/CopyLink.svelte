<script lang="ts">
	import { onMount, tick } from 'svelte';
	import CopyIcon from '@lucide/svelte/icons/link';
	import CheckIcon from '@lucide/svelte/icons/check';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	let {
		href,
		label = 'Copier le lien',
		accessibleLabel
	}: { href: string; label?: string; accessibleLabel?: string } = $props();
	let copied = $state('');
	let manual = $state('');
	let field = $state<HTMLInputElement | null>(null);
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	const copy = async () => {
		const target = href;
		const absolute = new URL(target, window.location.href).href;
		try {
			await navigator.clipboard.writeText(absolute);
			manual = '';
			copied = target;
		} catch {
			copied = '';
			manual = target;
			await tick();
			field?.focus();
			field?.select();
		}
	};
</script>

<div class="grid min-w-0 justify-items-start gap-1">
	<Button variant="ghost" onclick={copy} disabled={!ready} class="min-h-11 px-2" aria-label={accessibleLabel}>
		{#if copied === href}<CheckIcon aria-hidden="true" data-icon="inline-start" />{:else}<CopyIcon
				aria-hidden="true"
				data-icon="inline-start"
			/>{/if}
		{label}
	</Button>
	<span aria-live="polite" class="text-xs text-muted-foreground"
		>{copied === href ? 'Lien copié.' : manual === href ? 'Sélectionnez le lien pour le copier.' : ''}</span
	>
	{#if manual === href}<Input
			readonly
			aria-label="Lien à copier"
			bind:ref={field}
			value={new URL(href, window.location.href).href}
		/>{/if}
</div>
