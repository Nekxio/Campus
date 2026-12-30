<script lang="ts">
	import LinkIcon from '@lucide/svelte/icons/link';
	import CopyButton from './CopyButton.svelte';
	let {
		href,
		label = 'Copier le lien',
		accessibleLabel,
		disabled = false
	}: { href: string; label?: string; accessibleLabel?: string; disabled?: boolean } = $props();
</script>

<div class="grid min-w-0 justify-items-start gap-1">
	<CopyButton
		value={href}
		href
		{label}
		{accessibleLabel}
		{disabled}
		class="px-2"
		failure="Copie impossible. Sélectionnez le lien pour le copier."
	>
		<LinkIcon aria-hidden="true" data-icon="inline-start" />
	</CopyButton>
</div>
