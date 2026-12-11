<script lang="ts">
	import ApplicationAccess from '#lib/components/auth/ApplicationAccess.svelte';
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let fragment = $state('');
	let busy = $state(false);
	const title = $derived(data.action === 'unsubscribe' ? 'Me désinscrire' : 'Recevoir les notifications par e-mail');
	const [id, token] = $derived(fragment.split('.'));
	onMount(() => {
		fragment = window.location.hash.slice(1);
		if (fragment) window.history.replaceState(window.history.state, '', window.location.pathname);
	});
	const withdraw: SubmitFunction = ({ cancel }) => {
		if (busy) {
			cancel();
			return;
		}
		busy = true;
		return async ({ update }) => {
			try {
				await update({ refreshAll: false });
			} finally {
				busy = false;
			}
		};
	};
</script>

<PageHead {title} description="Gérer les notifications de quiz par e-mail." />

<ApplicationAccess>
	<section aria-labelledby="notification-title">
		<h1 id="notification-title" class="section-title">{title}</h1>
		{#if form?.message}
			<p class="mt-3 text-sm" role={form.success ? 'status' : 'alert'}>{form.message}</p>
		{/if}
		{#if form && 'withdrawal' in form && form.withdrawal}
			<div class="mt-4 grid gap-1 text-sm">
				<a
					class="flex min-h-11 w-fit items-center rounded-sm underline underline-offset-4"
					data-sveltekit-reload
					href="{resolve('/notifications/[action]', { action: 'unsubscribe' })}{form.withdrawal}">Retirer mon accord</a
				>
				<p class="text-muted-foreground">Conservez le lien de désinscription de votre première demande.</p>
			</div>
		{:else if !form?.success}
			{#if data.action === 'subscribe'}
				<p class="mt-3 text-sm">Ouvrez le formulaire dans le pied de page de votre classe.</p>
			{:else if id && token}
				<form method="POST" use:enhance={withdraw} class="mt-4 grid gap-4">
					<input type="hidden" name="id" value={id} />
					<input type="hidden" name="token" value={token} />
					<p class="text-sm">Votre enseignant pourra continuer à vous donner vos codes en classe.</p>
					<Button type="submit" disabled={busy}>{title}</Button>
				</form>
			{:else}
				<p class="mt-3 text-sm">Ouvrez le lien complet fourni lors de votre inscription ou dans un e-mail de quiz.</p>
			{/if}
		{/if}
		<a
			class="mt-3 inline-flex min-h-11 items-center py-2 text-sm underline underline-offset-4"
			href={resolve('/confidentialite')}>Politique de confidentialité</a
		>
	</section>
</ApplicationAccess>
