<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import { notifyAfterNavigation } from '#lib/client/notifications.js';
	import { passkeySignInSchema } from '#lib/teaching/action-responses.js';
	import { onMount } from 'svelte';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { authClient } from '#lib/auth-client.js';
	import ApplicationAccess from '#lib/components/auth/ApplicationAccess.svelte';
	import PrivacyNotice from '#lib/components/legal/PrivacyNotice.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	let ready = $state(false);
	let busy = $state(false);
	let issue = $state('');
	onMount(() => {
		ready =
			window.isSecureContext &&
			typeof window.PublicKeyCredential !== 'undefined' &&
			typeof navigator.credentials?.get === 'function';
		if (!ready)
			issue = 'Ouvrez cette demande dans un navigateur compatible avec les clés d’accès, en connexion sécurisée.';
	});
	const signIn = async () => {
		if (!data.application || busy || !ready) return;
		busy = true;
		issue = '';
		try {
			const result = await authClient.signIn.passkey();
			if (result.error || !passkeySignInSchema.safeParse(result.data).success)
				throw new Error('La connexion n’a pas abouti. Réessayez avec l’appareil sur lequel votre clé est disponible.');
			notifyAfterNavigation('signed-in');
			window.location.reload();
		} catch (cause) {
			issue =
				cause instanceof Error && cause.message.startsWith('La connexion')
					? cause.message
					: 'La connexion n’a pas abouti. Réessayez avec votre clé d’accès.';

			busy = false;
		}
	};
</script>

<PageHead
	title="Connexion d’une application"
	description="Se connecter avant de choisir les droits accordés à une application."
/>
<ApplicationAccess compact={!!data.application}>
	{#if !data.application}
		<h1 class="mb-4 page-title">La demande est indisponible</h1>
		<p class="text-sm leading-normal text-muted-foreground">{data.issue}</p>
	{:else}
		<h1 class="mb-4 page-title">
			Connecter {data.application.name} à Campus
		</h1>
		<p class="supporting-text">
			La connexion confirme votre identité. Elle n’accorde aucun nouveau droit à l’application.
		</p>
		<div class="mb-5">
			<PrivacyNotice>
				Votre clé d’accès sécurise votre compte. Campus ne reçoit aucune donnée biométrique.
			</PrivacyNotice>
		</div>
		<noscript><p class="mb-4 supporting-text">Activez JavaScript pour utiliser votre clé d’accès.</p></noscript>
		<Button type="button" class="min-h-12 w-full" onclick={signIn} disabled={!ready || busy} aria-busy={busy}
			>{#if busy}<Spinner aria-hidden="true" />{:else}<KeyRoundIcon aria-hidden="true" />{/if}Continuer avec ma clé
			d’accès</Button
		>
		<p
			class={[
				'text-sm leading-normal',
				(issue || busy) && 'mt-4 min-h-6',
				issue ? 'text-destructive' : 'text-muted-foreground'
			]}
			role="status"
		>
			{issue || (busy ? 'Choisissez votre clé d’accès dans la fenêtre de votre appareil.' : '')}
		</p>
	{/if}
</ApplicationAccess>
