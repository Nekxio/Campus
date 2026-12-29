<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	let {
		status,
		audience = 'general',
		classId
	}: {
		status: number;
		audience?: 'general' | 'public' | 'teacher';
		classId?: string | null;
	} = $props();
	const missing = $derived(status === 404);
	const unavailable = $derived(status >= 500);
	const teacher = $derived(audience === 'teacher');
	const title = $derived(
		missing
			? teacher
				? 'Cet élément est introuvable'
				: 'Cette page est introuvable'
			: unavailable
				? teacher
					? 'Cet espace ne répond pas pour le moment'
					: 'Cette page ne répond pas pour le moment'
				: 'Cette page n’est pas accessible'
	);
	const description = $derived(unavailable ? 'Réessayez dans un instant.' : 'Vérifiez l’adresse de la page.');
</script>

<PageHead {title} {description} />

<div class="error-content">
	<h1 class="page-title">{title}</h1>
	{#if unavailable || teacher}<p class="error-description reading-text">{description}</p>{/if}
	<div class="error-recovery">
		<div class="error-actions flex flex-wrap gap-3">
			{#if unavailable}
				<Button href={page.url.href} data-sveltekit-reload>Réessayer</Button>
			{/if}
			{#if audience === 'public' && classId}
				<Button variant="outline" href={resolve('/classes/[classId]', { classId })} data-sveltekit-reload>
					Voir les cours de la classe
				</Button>
			{:else if teacher}
				<Button variant="outline" href={resolve('/')}>Retour à mon accueil</Button>
			{:else if audience === 'public'}
				<p class="text-sm leading-relaxed text-muted-foreground">Demandez le lien du cours à votre enseignant.</p>
			{:else if !unavailable}
				<p class="text-sm leading-relaxed text-muted-foreground">{description}</p>
			{/if}
		</div>
	</div>
</div>

<style>
	.error-content {
		max-width: 38rem;
		margin-block: clamp(1.5rem, 7vh, 6rem);
		margin-inline: auto;
		overflow-wrap: anywhere;
	}
	.error-description {
		max-width: 65ch;
		margin-top: 1.5rem;
		color: var(--muted-foreground);
	}
	.error-recovery {
		margin-top: 1rem;
	}
	@media (max-width: 25rem) {
		.error-actions {
			flex-direction: column;
			align-items: stretch;
		}
	}
</style>
