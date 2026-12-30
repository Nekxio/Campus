<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { z } from 'zod';
	import { focusFirstInvalidField } from '#lib/client/form-feedback.js';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import PrivacyNotice from '#lib/components/legal/PrivacyNotice.svelte';
	import AccountChangesGuard from '#lib/components/teacher/AccountChangesGuard.svelte';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import {
		calendarCommandSchema,
		calendarSettingsSchema,
		type CalendarCommand,
		type CalendarSettings
	} from '#lib/domain/calendar-subscription.js';
	import { formatLessonDate } from '#lib/teaching/calendar.js';
	import CalendarMappings from './CalendarMappings.svelte';
	import type { CalendarSettingsCommand } from './commands.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';

	let { initial }: { initial: CalendarSettings } = $props();
	let settings = $state.raw(untrack(() => initial));
	let pending = $state<CalendarSettingsCommand['action'] | null>(null);
	const busy = $derived(pending !== null);
	let previewedUrl = $state('');
	let mappingDirty = $state(false);
	let issue = $state('');
	let confirmation = $state('');
	let confirmingDisconnect = $state(false);
	let issueElement = $state<HTMLDivElement | null>(null);
	let urlInput = $state<HTMLInputElement | null>(null);
	let heading = $state<HTMLHeadingElement | null>(null);
	let syncButton = $state<HTMLButtonElement | null>(null);
	let keepConnectionButton = $state<HTMLButtonElement | null>(null);
	let disconnectButton = $state<HTMLButtonElement | null>(null);
	const setDisconnectConfirmation = async (open: boolean) => {
		confirmingDisconnect = open;
		await tick();
		(open ? keepConnectionButton : disconnectButton)?.focus();
		if (open) document.getElementById('calendar-disconnect')?.scrollIntoView({ block: 'nearest' });
	};
	const previewSchema = calendarCommandSchema.options[0].extend({
		url: z
			.string()
			.trim()
			.min(1, 'Renseignez le lien d’abonnement iCalendar.')
			.max(2048, 'Le lien est trop long.')
			.refine(
				(value) => !value || (URL.canParse(value) && new URL(value).protocol === 'https:'),
				'Renseignez le lien HTTPS privé fourni par Pronote Campus.'
			)
	});
	const form = superForm(defaults({ action: 'preview' as const, url: '' }, zod4Client(previewSchema)), {
		id: 'school-calendar',
		validators: zod4Client(previewSchema),
		dataType: 'json',
		applyAction: 'never',
		invalidateAll: false,
		resetForm: false,
		taintedMessage: false
	});
	const { form: formData, errors } = form;
	const urlChanged = $derived($formData.url.trim() !== previewedUrl);
	const dirty = $derived(urlChanged || mappingDirty);
	const transport = createFormActionTransport(form);
	const execute = async (command: CalendarSettingsCommand, success: string) => {
		if (busy) return;
		pending = command.action;
		confirmation = '';
		issue = '';
		try {
			const previousPreview = settings.connection?.previewAt;
			settings = await transport.submit(
				'/enseignant/applications?/calendarCommand',
				command,
				calendarSettingsSchema.parse
			);
			confirmation = settings.connection?.error && command.action === 'sync' ? '' : success;
			if (command.action === 'preview') {
				previewedUrl = command.url.trim();
				if (previousPreview !== settings.connection?.previewAt) mappingDirty = false;
			}
			if (command.action === 'connect' || command.action === 'disconnect') {
				confirmingDisconnect = false;
				form.reset();
				previewedUrl = '';
				mappingDirty = false;
			}
			await tick();
			if (command.action === 'preview') document.getElementById('calendar-mappings-heading')?.focus();
			else if (command.action !== 'sync') heading?.focus();
		} catch (cause) {
			issue =
				cause instanceof TeachingRequestError
					? cause.message
					: 'Calendrier indisponible. Vos choix sont conservés. Réessayez.';
			if (command.action === 'preview' && cause instanceof TeachingRequestError && cause.status === 422) {
				errors.set({ url: [issue] });
				issue = '';
			}
		} finally {
			pending = null;
			await tick();
			if (command.action === 'preview' && $errors.url?.length) urlInput?.focus();
			else if (issue) issueElement?.focus();
			else if (command.action === 'sync' && document.activeElement === document.body) syncButton?.focus();
		}
	};
	const preview = async (event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
		event.preventDefault();
		if (busy) return;
		const formElement = event.currentTarget;
		const checked = await form.validateForm({ update: true });
		if (!checked.valid) {
			confirmation = '';
			await focusFirstInvalidField(formElement);
			return;
		}
		await execute(checked.data, '');
	};
	const connect = async (mappings: Extract<CalendarCommand, { action: 'connect' }>['mappings']) => {
		if (settings.connection)
			await execute(
				{ action: 'connect', revision: settings.connection.revision, mappings },
				'Retrouvez les séances importées dans « Classe et planning ».'
			);
	};
</script>

<AccountChangesGuard
	{dirty}
	pending={busy}
	title="Quitter la configuration du calendrier ?"
	description="Si vous quittez cette page, vous perdrez vos modifications du lien ou des associations de cours."
/>

<section id="calendrier" aria-labelledby="school-calendar-heading">
	<form
		id="calendar-form"
		method="POST"
		use:transport.enhance
		onsubmit={transport.handleSubmit(preview)}
		novalidate
		class="@container/calendar flex min-w-0 flex-col gap-5"
		aria-busy={busy}
	>
		<header class="flex flex-wrap items-center gap-x-3 gap-y-2">
			<h2 id="school-calendar-heading" tabindex="-1" bind:this={heading} class="panel-title">Calendrier de l’école</h2>
			<Badge variant="secondary"
				>{settings.connection?.active
					? 'Synchronisation active'
					: settings.connection
						? settings.connection.previewAt && !settings.connection.mappings.length && !settings.connection.lastSuccess
							? 'Aperçu à associer'
							: 'Synchronisation arrêtée'
						: 'Non connecté'}</Badge
			>
		</header>
		<p role="status" class={confirmation ? 'text-sm font-medium' : 'sr-only'}>{confirmation}</p>
		{#if issue}
			<Alert.Root variant="destructive" role="alert" tabindex={-1} bind:ref={issueElement}>
				<Alert.Title>Calendrier à vérifier</Alert.Title>
				<Alert.Description>{issue}</Alert.Description>
			</Alert.Root>
		{/if}
		{#if settings.connection?.active}
			<div class="controls">
				<div class="grid min-w-0 gap-3 text-sm">
					<p class="text-muted-foreground">Actualisation automatique une fois par jour lorsque vous utilisez Campus.</p>
					<dl class="flex flex-wrap gap-x-8 gap-y-3">
						<div>
							<dt class="text-muted-foreground">Dernière réussite</dt>
							<dd class="font-medium">
								{settings.connection.lastSuccess ? formatLessonDate(settings.connection.lastSuccess) : 'Aucune'}
							</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Dernière tentative</dt>
							<dd class="font-medium">
								{settings.connection.lastAttempt ? formatLessonDate(settings.connection.lastAttempt) : 'Aucune'}
							</dd>
						</div>
					</dl>
				</div>
				<Button
					type="button"
					variant="outline"
					bind:ref={syncButton}
					aria-describedby={settings.connection.error ? 'calendar-sync-error' : undefined}
					disabled={busy}
					onclick={() => execute({ action: 'sync', manual: true }, 'Calendrier actualisé.')}
				>
					{pending === 'sync' ? 'Actualisation en cours…' : 'Actualiser maintenant'}
				</Button>
			</div>
			{#if settings.connection.error}
				<p id="calendar-sync-error" role="status" class="text-sm text-destructive">{settings.connection.error}</p>
			{/if}
			{#if settings.connection.mappings.length}
				<div>
					<h3 id="connected-courses" class="item-title">Cours associés</h3>
					<ul aria-labelledby="connected-courses" class="divide-y divide-border text-sm wrap-anywhere">
						{#each settings.connection.mappings as mapping (mapping.course)}
							<li class="grid gap-x-5 gap-y-1 py-3 @lg/calendar:grid-cols-2">
								<span class="font-medium">{mapping.course}</span>
								<span class="text-muted-foreground"
									>{settings.contexts.find((context) => context.id === mapping.contextId)?.label ??
										'Cours archivé ou indisponible · association suspendue'}</span
								>
							</li>
						{/each}
					</ul>
				</div>
			{:else}
				<p class="text-sm text-muted-foreground">
					Aucun cours associé. Déconnectez le calendrier pour choisir de nouveaux cours.
				</p>
			{/if}
			{#if confirmingDisconnect}
				<section
					id="calendar-disconnect"
					aria-labelledby="calendar-disconnect-heading"
					class="flex scroll-mb-4 flex-col gap-3 rounded-lg bg-muted p-4"
				>
					<h3 id="calendar-disconnect-heading" class="font-semibold">Arrêter la synchronisation ?</h3>
					<p id="calendar-disconnect-info" class="text-sm text-muted-foreground">
						Les séances et leur préparation resteront dans Campus.
					</p>
					<div class="flex flex-col justify-end gap-3 @lg/calendar:flex-row @lg/calendar:flex-wrap">
						<Button
							type="button"
							variant="outline"
							aria-describedby="calendar-disconnect-info"
							disabled={busy}
							onclick={() => setDisconnectConfirmation(false)}
							bind:ref={keepConnectionButton}>Garder la connexion</Button
						>
						<Button
							type="button"
							variant="destructive"
							aria-describedby="calendar-disconnect-info"
							disabled={busy}
							onclick={() =>
								settings.connection &&
								execute(
									{ action: 'disconnect', revision: settings.connection.revision },
									'Calendrier déconnecté. Les séances et leur préparation sont conservées.'
								)}>{pending === 'disconnect' ? 'Déconnexion en cours…' : 'Confirmer la déconnexion'}</Button
						>
					</div>
				</section>
			{:else}
				<Button
					type="button"
					variant="destructive-outline"
					class="@lg/calendar:self-end"
					disabled={busy}
					onclick={() => setDisconnectConfirmation(true)}
					bind:ref={disconnectButton}>Déconnecter le calendrier</Button
				>
			{/if}
		{:else}
			<div>
				<Form.Field {form} name="url">
					<Form.Control id="calendar-feed-url">
						{#snippet children({ props })}
							<Form.Label>Lien d’abonnement iCalendar</Form.Label>
							<Form.Description>
								{mappingDirty
									? 'Un nouvel aperçu remplacera vos choix d’association.'
									: 'Collez le lien HTTPS privé de Pronote Campus. L’aperçu n’importe aucune séance.'}
							</Form.Description>
							<div class="controls">
								<Input
									{...props}
									type="url"
									name="url"
									bind:value={$formData.url}
									bind:ref={urlInput}
									oninput={() => {
										errors.clear();
										confirmation = '';
										issue = '';
									}}
									autocomplete="off"
									spellcheck={false}
									disabled={busy}
									required
									aria-required="true"
								/>
								<Button type="submit" variant="outline" disabled={busy}>
									{pending === 'preview' ? 'Lecture du calendrier…' : 'Examiner le calendrier'}
								</Button>
							</div>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors aria-live="polite" />
				</Form.Field>
				<PrivacyNotice>
					Campus conserve ce lien pour importer vos séances. Gardez-le privé, il donne accès à votre calendrier.
				</PrivacyNotice>
			</div>
			{#if settings.connection?.previewAt}
				{#key settings.connection.previewAt}
					<CalendarMappings
						{settings}
						{pending}
						{urlChanged}
						onconnect={connect}
						onchange={(changed) => {
							mappingDirty = changed;
						}}
					/>
				{/key}
			{/if}
		{/if}
		{#if settings.issues.length}
			<details>
				<summary class="min-h-11 cursor-pointer rounded-control py-3 text-sm font-medium">
					Séances à vérifier ({settings.issues.length})
				</summary>
				<ul class="divide-y divide-border text-sm">
					{#each settings.issues as item (item.lessonId)}
						<li class="min-w-0 wrap-anywhere">
							<a
								class="flex min-h-11 flex-col justify-center gap-1 py-2"
								href={resolve(
									`/enseignant/modules/[moduleId]?section=planning&contexte=${encodeURIComponent(item.contextId)}`,
									{ moduleId: item.moduleId }
								)}
							>
								<span class="font-medium text-primary underline underline-offset-4">{item.title}</span>
								<span class="text-muted-foreground">
									{item.status === 'cancelled'
										? 'Annulée par l’école · préparation conservée'
										: item.status === 'missing'
											? 'Absente du dernier calendrier · séance conservée'
											: 'Calendrier déconnecté · séance conservée'}
								</span>
							</a>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</form>
</section>

<style>
	.controls {
		display: grid;
		align-items: center;
		gap: 0.75rem;
	}
	@container calendar (min-width: 32rem) {
		.controls {
			grid-template-columns: minmax(0, 1fr) auto;
		}
	}
</style>
