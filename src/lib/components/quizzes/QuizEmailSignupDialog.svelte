<script lang="ts">
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { automaticConsentNotice, consentText } from '#lib/domain/quiz-email-notice.js';

	let { classId, enabled, domain }: { classId: string; enabled: boolean; domain?: string } = $props();
	const title = $derived(enabled ? 'Recevoir les notifications par e-mail' : 'Obtenir mon code de quiz');
	const footerActionClass =
		'inline-flex min-h-11 items-center rounded-sm text-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring';
	let ready = $state(false);
	let open = $state(false);
	let busy = $state(false);
	let feedback = $state<{ success: boolean; message: string; withdrawal?: string }>();
	onMount(() => {
		ready = true;
	});
	const focusFeedback = (element: HTMLElement) => {
		element.focus({ preventScroll: true });
		element.scrollIntoView({ block: 'center', behavior: 'instant' });
	};

	const submit: SubmitFunction = ({ cancel }) => {
		if (!enabled || busy) {
			cancel();
			return;
		}
		busy = true;
		feedback = undefined;
		return ({ result }) => {
			busy = false;
			const message = result.type === 'success' || result.type === 'failure' ? result.data?.message : undefined;
			const withdrawal = result.type === 'success' ? result.data?.withdrawal : undefined;
			feedback = {
				success: result.type === 'success',
				message: typeof message === 'string' ? message : 'La demande a échoué. Réessayez dans un instant.',
				withdrawal: typeof withdrawal === 'string' ? withdrawal : undefined
			};
		};
	};
</script>

<Dialog.Root bind:open>
	<DialogPrimitive.Trigger disabled={!ready} class={footerActionClass}>{title}</DialogPrimitive.Trigger>
	<Dialog.Content class="gap-4">
		<Dialog.Header class="text-left">
			<Dialog.Title>{title}</Dialog.Title>
			{#if !enabled}
				<Dialog.Description>
					Votre enseignant vous remet votre code individuel. Les inscriptions aux notifications par e-mail sont
					désactivées.
				</Dialog.Description>
			{:else if feedback?.success}
				<Dialog.Description>
					<span {@attach focusFeedback} tabindex="-1" role="status" class="flex items-center gap-2">
						<CircleCheckIcon class="size-5 shrink-0 text-foreground" aria-hidden="true" />
						{feedback.message}
					</span>
				</Dialog.Description>
			{:else}
				<Dialog.Description>Campus envoie les codes et liens d’accès aux quiz de votre classe.</Dialog.Description>
				<p class="text-sm text-muted-foreground">{automaticConsentNotice}</p>
			{/if}
		</Dialog.Header>
		{#if enabled && !feedback?.success}
			<form
				method="POST"
				action={resolve('/notifications/[action]', { action: 'subscribe' })}
				use:enhance={submit}
				class="grid gap-4"
			>
				<input type="hidden" name="classId" value={classId} />
				<label class="grid gap-1.5 text-sm">
					Adresse e-mail
					<Input
						name="email"
						type="email"
						autocomplete="email"
						placeholder={domain ? `prenom.nom@${domain}` : undefined}
						maxlength={254}
						required
					/>
				</label>
				<label class="flex min-h-11 items-start gap-3 text-sm">
					<input class="mt-0.5 size-4 shrink-0" name="consent" type="checkbox" required />
					{consentText}
				</label>
				{#if feedback}
					<p {@attach focusFeedback} tabindex="-1" role="alert" class="text-sm text-destructive">
						{feedback.message}
					</p>
				{/if}
				<div class="flex flex-wrap items-center gap-3">
					<a
						href={resolve('/confidentialite')}
						class="inline-flex min-h-11 items-center rounded-sm text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
						>Politique de confidentialité</a
					>
					<Button type="submit" class="min-h-11 grow" disabled={busy}>
						{busy ? 'Enregistrement…' : 'Enregistrer ma demande'}
					</Button>
				</div>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>

{#if !open && feedback?.withdrawal}
	<a
		class={footerActionClass}
		href="{resolve('/notifications/[action]', { action: 'unsubscribe' })}{feedback.withdrawal}">Retirer mon accord</a
	>
{/if}
