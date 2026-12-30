<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import MailIcon from '@lucide/svelte/icons/mail';
	import QuizRoomAccessAction from './QuizRoomAccessAction.svelte';
	import { quizEmailError, quizEmailRoomSchema, type QuizEmailInvitationSelection } from '#lib/domain/quiz-email.js';
	import { studentRosterMarker } from '#lib/domain/roster-import.js';
	import { onMount } from 'svelte';
	import type { z } from 'zod';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';

	let { endpoint }: { endpoint: string } = $props();
	type Room = z.infer<typeof quizEmailRoomSchema>;
	let room = $state<Room>();
	let unchecked = $state<string[]>([]);
	let savedAbsences: string[] = [];
	let retry = $state<QuizEmailInvitationSelection[]>([]);
	let message = $state('');
	let busy = $state(false);
	let refreshFailed = $state(false);
	let open = $state(false);
	let refresh: AbortController | undefined;
	const byStudent = $derived(new Map(room?.deliveries.map(({ studentId, state }) => [studentId, state])));
	const canSelect = ({ id, joined, suppressed }: Room['participants'][number]) =>
		!joined && !suppressed && !byStudent.has(id);
	const selected = $derived(
		room?.participants.flatMap((person) =>
			canSelect(person) && !unchecked.includes(person.id) ? [{ studentId: person.id, consentId: person.consentId }] : []
		) ?? []
	);
	const pending = $derived(room?.deliveries.filter(({ state }) => state === 'pending').length ?? 0);
	const accepted = $derived(
		room?.deliveries.filter(({ state }) => ['accepted', 'sent', 'delivered'].includes(state)).length ?? 0
	);
	const failed = $derived((room?.deliveries.length ?? 0) - pending - accepted);
	const deliveryLabels = {
		pending: 'En file d’envoi',
		accepted: 'Pris en charge',
		sent: 'Envoyé',
		delivered: 'Distribué',
		failed: 'Échec de l’envoi',
		quota: 'Quota atteint',
		bounced: 'Adresse rejetée',
		complained: 'Plainte signalée',
		suppressed: 'Adresse exclue par Resend'
	};

	const get = async () => {
		if (refresh) return;
		const request = new AbortController();
		refresh = request;
		try {
			const response = await fetch(endpoint + '/quiz-email', {
				signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)])
			});
			if (!response.ok) throw new Error();
			const next = quizEmailRoomSchema.parse(await response.json());
			if (request.signal.aborted) return;
			room = next;
			refreshFailed = false;
		} catch {
			if (!request.signal.aborted) refreshFailed = true;
		} finally {
			if (refresh === request) refresh = undefined;
		}
	};
	const cancelRefresh = () => {
		refresh?.abort();
		refresh = undefined;
	};
	const onOpenChange = (next: boolean) => {
		if (!next) {
			cancelRefresh();
			return;
		}
		room = undefined;
		refreshFailed = false;
		unchecked = [...savedAbsences];
		void get();
	};
	onMount(() => {
		const interval = window.setInterval(() => {
			if (open && !busy && room?.enabled && !document.hidden) void get();
		}, 5000);
		return () => {
			window.clearInterval(interval);
			cancelRefresh();
		};
	});
	const send = async (students: QuizEmailInvitationSelection[]) => {
		if (busy || refreshFailed || !students.length) return;
		busy = true;
		cancelRefresh();
		message = '';
		try {
			const response = await fetch(endpoint + '/quiz-email', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ students })
			});
			const value = await response.json();
			if (!response.ok) {
				const detail = quizEmailError.safeParse(value).data?.message ?? 'Envoi indisponible.';
				if (response.status === 409) {
					retry = [];
					message = detail;
					await get();
					return;
				}
				throw new Error(detail);
			}
			room = quizEmailRoomSchema.parse(value);
			savedAbsences = [...unchecked];
			retry = [];
		} catch (cause) {
			retry = students;
			message = cause instanceof Error ? cause.message : 'Envoi indisponible.';
		} finally {
			busy = false;
		}
	};
</script>

<Dialog.Root bind:open {onOpenChange}>
	<DialogPrimitive.Trigger>
		{#snippet child({ props })}
			<QuizRoomAccessAction {...props} label="Inviter par e-mail">
				<MailIcon aria-hidden="true" />
			</QuizRoomAccessAction>
		{/snippet}
	</DialogPrimitive.Trigger>
	<Dialog.Content
		showCloseButton={false}
		class="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 overflow-hidden p-4 sm:max-w-2xl sm:p-6"
		onEscapeKeydown={(event) => {
			if (busy) event.preventDefault();
		}}
		onInteractOutside={(event) => {
			if (busy) event.preventDefault();
		}}
	>
		<Dialog.Header class="text-left">
			<Dialog.Title>Invitations au quiz</Dialog.Title>
			{#if room?.participants.length}
				<Dialog.Description>Décochez les étudiants absents avant d’envoyer les invitations.</Dialog.Description>
			{/if}
		</Dialog.Header>
		<div class="min-h-0 overflow-y-auto px-1">
			{#if refreshFailed}
				<p class="text-sm" role="status">Liste des destinataires momentanément indisponible.</p>
				<Button class="mt-2" variant="outline" onclick={get}>Actualiser la liste</Button>
			{:else if !room}
				<p class="text-sm" role="status">Chargement des participants…</p>
			{:else if !room.enabled}
				<p class="text-sm text-muted-foreground">Les envois par e-mail sont désactivés.</p>
			{:else if room.participants.length}
				<fieldset disabled={busy}>
					<legend class="sr-only">Destinataires des invitations</legend>
					<ul class="divide-y">
						{#each room.participants as person (person.id)}
							{@const state = byStudent.get(person.id)}
							{@const detail = state
								? deliveryLabels[state]
								: person.joined
									? 'Déjà connecté'
									: person.suppressed
										? 'Envois suspendus'
										: null}
							<li class="px-3 py-2">
								<label class="flex min-h-11 items-center gap-3">
									<input
										type="checkbox"
										class="size-4 shrink-0"
										disabled={!canSelect(person)}
										checked={canSelect(person) && !unchecked.includes(person.id)}
										onchange={(event) => {
											unchecked = event.currentTarget.checked
												? unchecked.filter((id) => id !== person.id)
												: [...unchecked, person.id];
										}}
									/>
									<span class="min-w-0 wrap-anywhere">
										<span class="font-medium">{person.name}</span>
										{#if person.homonym}<span class="text-muted-foreground">
												· {studentRosterMarker(person.id)}</span
											>{/if}
										<span class="block text-xs text-muted-foreground">
											{person.email}{#if detail}
												· {detail}{/if}
										</span>
									</span>
								</label>
							</li>
						{/each}
					</ul>
				</fieldset>
			{:else}
				<p class="text-sm text-muted-foreground" role="status">
					Aucune adresse rattachée pour les invitations. Distribuez les codes individuels dans la salle.
				</p>
			{/if}
			{#if room?.alert}
				<p role="status" class="mt-2 text-sm text-destructive">
					Des plaintes ou rejets récents sont à vérifier dans Resend.
				</p>
			{/if}
			{#if pending || accepted || failed}
				<p role="status" class="mt-2 text-sm">
					{pending} en attente · {accepted} pris en charge · {failed} en échec.
					{#if pending}Attendez la prise en charge avant de démarrer.{/if}
				</p>
			{/if}
			{#if message}<p role="alert" class="mt-2 text-sm text-destructive">{message}</p>{/if}
			{#if retry.length && !refreshFailed}
				<Button class="mt-2" variant="outline" onclick={() => send(retry)} disabled={busy}
					>Réessayer les mêmes envois</Button
				>
			{/if}
		</div>
		{#if room?.participants.length}
			<p class="text-sm text-muted-foreground" role="status">
				{selected.length} invitation{selected.length > 1 ? 's' : ''} à envoyer.
			</p>
		{/if}
		<Dialog.Footer>
			<DialogPrimitive.Close>
				{#snippet child({ props })}
					<Button {...props} variant="outline" class="min-h-11" disabled={busy}>
						{room?.deliveries.length && !selected.length ? 'Fermer' : 'Annuler'}
					</Button>
				{/snippet}
			</DialogPrimitive.Close>
			<Button class="min-h-11" onclick={() => send(selected)} disabled={busy || refreshFailed || !selected.length}>
				{busy ? 'Envoi en cours…' : 'Envoyer les invitations'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
