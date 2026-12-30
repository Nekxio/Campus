<script lang="ts">
	import { resolve } from '$app/paths';

	import { focusFirstInvalidField } from '#lib/client/form-feedback.js';
	import { onMount, tick, untrack } from 'svelte';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import InfoIcon from '@lucide/svelte/icons/info';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { consentRedirectResponse } from '#lib/teaching/action-responses.js';
	import { defaults, superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getInitials } from '#lib/profile.js';
	import {
		consentDecisionSchema,
		adjustMcpScopes,
		missingScopeDependencies,
		mcpScopes,
		groupMcpScopes,
		isStudentDataScope,
		scopeDetails,
		type ConsentDecision,
		type McpScope
	} from '#lib/domain/remote-mcp.js';
	import type { readOAuthRequest } from '#lib/server/mcp/consent.js';
	let {
		application,
		name,
		initialForm,
		initialIssue = '',
		initialStatus = 200
	}: {
		application: Awaited<ReturnType<typeof readOAuthRequest>>;
		name: string;
		initialForm?: SuperValidated<ConsentDecision>;
		initialIssue?: string;
		initialStatus?: number;
	} = $props();
	const reviewed = untrack(() => application);
	const unavailable = reviewed.scopes.flatMap((scope) => {
		const missing = missingScopeDependencies([scope]).filter((dependency) => !reviewed.scopes.includes(dependency));
		return missing.length ? [{ scope, missing }] : [];
	});
	const available = reviewed.scopes.filter((scope) => !unavailable.some((item) => item.scope === scope));
	const consentForm = superForm<ConsentDecision>(
		untrack(() => initialForm) ??
			defaults(
				{
					oauthQuery: reviewed.oauthQuery,
					accept: true,
					persistent: reviewed.persistent,
					scopes: reviewed.selectedScopes
				},
				zod4Client(consentDecisionSchema)
			),
		{
			id: 'application-consent',
			validators: zod4Client(consentDecisionSchema),
			dataType: 'form',
			invalidateAll: false,
			applyAction: 'never',
			resetForm: false,
			taintedMessage: false
		}
	);
	const { form: consentData } = consentForm;
	// A narrower request may omit prerequisites for rights granted in a previous session.
	if (unavailable.length) {
		$consentData.scopes = $consentData.scopes.filter((scope) => available.includes(scope));
		$consentData.allRequested = false;
	}
	const transport = createFormActionTransport(consentForm);
	let busy = $state(false);
	let issue = $state(untrack(() => initialIssue));
	let issueElement = $state<HTMLDivElement | null>(null);
	let expired = $state(untrack(() => initialStatus === 400));
	let refused = $state(false);
	let hydrated = $state(false);
	onMount(() => {
		hydrated = true;
	});
	const allAvailable = available.length > 1 && !unavailable.length;
	const privateData = available.some(isStudentDataScope);
	const requestedGroups = groupMcpScopes(available);
	const groups = $derived(
		requestedGroups.map((group) => ({
			...group,
			selected: $consentData.allRequested
				? group.scopes.length
				: group.scopes.filter((scope) => $consentData.scopes.includes(scope)).length
		}))
	);
	const showInitialErrors = untrack(() => Boolean(initialForm?.errors.scopes));
	let expandedGroups = $state<Record<string, boolean>>(
		Object.fromEntries(requestedGroups.map((group) => [group.id, showInitialErrors]))
	);
	const required = (scope: McpScope) => scope === 'modules:read';
	const allowRenewal = $derived($consentData.allRequested || $consentData.scopes.includes('offline_access'));
	let automatic = $state<McpScope[]>([]);
	const toggleScopes = (scopes: McpScope[], checked: boolean) => {
		const selected = $consentData.allRequested ? available : $consentData.scopes;
		// Rebuild prerequisites from deliberate choices so undoing a choice removes only its unused rights.
		let choices = selected.filter((scope) => $consentData.allRequested || !automatic.includes(scope));
		if (checked) choices.push(...scopes);
		else {
			const remaining = adjustMcpScopes(available, selected, scopes, false);
			choices = choices.filter((scope) => remaining.includes(scope));
		}
		$consentData.allRequested = false;
		$consentData.scopes = adjustMcpScopes(available, [], choices, true);
		automatic = $consentData.scopes.filter((scope) => !choices.includes(scope));
		if (!allowRenewal) $consentData.persistent = false;
	};
	const decide = async (accept: boolean, formElement?: HTMLFormElement) => {
		if (busy || expired) return;
		busy = true;
		$consentData.accept = accept;
		const checked = await consentForm.validateForm({ update: true });
		if (!checked.valid) {
			for (const group of groups) expandedGroups[group.id] = true;
			busy = false;

			if (formElement) await focusFirstInvalidField(formElement);
			return;
		}
		issue = '';
		try {
			const target = await transport.submit(
				'/autoriser?' + reviewed.oauthQuery + '&/decideConsent',
				{ ...checked.data, accept },
				(value) => consentRedirectResponse(value, window.location.origin, reviewed.oauthQuery)
			);
			refused = !accept;

			await tick();
			window.location.assign(target);
		} catch (cause) {
			expired = cause instanceof TeachingRequestError && cause.status === 400;
			issue =
				cause instanceof Error && !(cause instanceof TypeError) && !(cause instanceof SyntaxError)
					? cause.message
					: 'La décision n’a pas pu être confirmée. Réessayez.';

			busy = false;
			await tick();
			issueElement?.focus();
		}
	};
</script>

<h1 class="mb-2 page-title">
	{refused ? 'Demande refusée' : 'Autoriser ' + reviewed.name}
</h1>
{#if !refused}<p class="supporting-text">Nom déclaré par l’application</p>{/if}
<div class="my-5 flex items-center gap-3">
	<Avatar.Root class="size-10 shrink-0" aria-hidden="true"
		><Avatar.Fallback>{getInitials(name)}</Avatar.Fallback></Avatar.Root
	>
	<div class="min-w-0">
		<p class="text-sm leading-normal font-medium">{name}</p>
		<p class="text-xs text-muted-foreground">Espace enseignant</p>
	</div>
</div>
<form
	method="POST"
	novalidate
	aria-busy={busy}
	action={'/autoriser?' + reviewed.oauthQuery + '&/decideConsent'}
	enctype="multipart/form-data"
	use:transport.enhance
	onsubmit={transport.handleSubmit((event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
		event.preventDefault();
		const accept = event.submitter?.getAttribute('value') !== 'false';
		void decide(accept, event.currentTarget);
	})}
>
	<input type="hidden" name="oauthQuery" value={$consentData.oauthQuery} />
	<input type="hidden" name="__superform_id" value="application-consent" />
	<input type="hidden" name="scopes" value="modules:read" />
	<Form.Fieldset form={consentForm} name="scopes" class="gap-0" disabled={busy || expired}>
		<Form.Legend variant="panel">Droits demandés</Form.Legend>
		<p class="mt-1 mb-3 supporting-text">La lecture de vos modules et barèmes est obligatoire.</p>
		<div class="rounded-container border bg-card px-3">
			{#each groups as group (group.id)}
				<div class={['permission-group', { enhanced: hydrated }]}>
					{#if hydrated}
						<label class="group-toggle">
							<input
								type="checkbox"
								aria-labelledby={'consent-group-' + group.id}
								aria-describedby={'consent-group-count-' + group.id}
								checked={$consentData.allRequested || group.selected === group.scopes.length}
								{@attach (element) => {
									element.indeterminate = group.selected > 0 && group.selected < group.scopes.length;
								}}
								onchange={(event) => toggleScopes(group.scopes, event.currentTarget.checked)}
								disabled={group.scopes.every(required)}
								class="size-5 shrink-0 rounded border-(--control-border) accent-primary not-checked:not-indeterminate:bg-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
							/>
						</label>
					{/if}
					<details class="group min-w-0" open={expandedGroups[group.id]}>
						<summary
							class="group-summary rounded-control"
							onclick={(event) => {
								event.preventDefault();
								expandedGroups[group.id] = !expandedGroups[group.id];
							}}
						>
							<div class="min-w-0">
								<span id={'consent-group-' + group.id} class="text-sm font-medium">{group.title}</span>
								<span id={'consent-group-count-' + group.id} class="block text-xs text-muted-foreground">
									{#if hydrated}{group.selected} / {group.scopes.length} sélectionné{group.scopes.length > 1
											? 's'
											: ''}{:else}{group.scopes.length}
										droit{group.scopes.length > 1 ? 's' : ''} demandé{group.scopes.length > 1 ? 's' : ''}{/if}
								</span>
								{#if group.notice}<span class="block text-xs font-medium">{group.notice}</span>{/if}
							</div>
							<ChevronDownIcon
								class="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
								aria-hidden="true"
							/>
						</summary>
						{#each group.scopes as scope (scope)}
							<div class="permission-row">
								<Form.Control
									>{#snippet children({ props })}
										<Form.Label class="min-h-11 cursor-pointer gap-3 leading-6">
											<input
												type="checkbox"
												{...props}
												aria-describedby={[props['aria-describedby'], 'consent-description-' + scope]
													.filter(Boolean)
													.join(' ')}
												name="scopes"
												value={scope}
												checked={$consentData.allRequested || $consentData.scopes.includes(scope)}
												onchange={(event) => toggleScopes([scope], event.currentTarget.checked)}
												class="size-5 shrink-0 rounded border-(--control-border) accent-primary not-checked:bg-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
												disabled={required(scope)}
											/>
											{scopeDetails[scope].title}{required(scope) ? '' : ' (optionnel)'}
										</Form.Label>
										<p id={'consent-description-' + scope} class="ml-8 text-sm text-muted-foreground">
											{scopeDetails[scope].description}
										</p>
									{/snippet}</Form.Control
								>
							</div>
						{/each}
					</details>
				</div>
			{/each}
		</div>
		{#each unavailable as { scope, missing } (scope)}
			<p class="mt-3 text-sm text-muted-foreground">
				« {scopeDetails[scope].title} » est indisponible. L’application n’a pas demandé {missing
					.map((dependency) => '« ' + scopeDetails[dependency].title + ' »')
					.join(' et ')}.
			</p>
		{/each}
		<Form.FieldErrors />
	</Form.Fieldset>
	{#if allAvailable}
		<label class="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
			<input
				type="checkbox"
				name="allRequested"
				value="true"
				checked={$consentData.allRequested}
				onchange={(event) => {
					$consentData.allRequested = event.currentTarget.checked;
					if (!allowRenewal) $consentData.persistent = false;
				}}
				disabled={busy || expired}
				class="size-5 shrink-0 rounded border-(--control-border) accent-primary not-checked:bg-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
			/>
			Tout autoriser{reviewed.scopes.length === mcpScopes.length ? '' : ' parmi les droits demandés'}
		</label>
	{/if}
	{#if reviewed.scopes.includes('offline_access')}
		<Form.Field form={consentForm} name="persistent">
			<Form.Control>
				{#snippet children({ props })}
					<div class="permission">
						<Form.Label class="min-h-11 cursor-pointer gap-3 leading-6">
							<input
								{...props}
								type="checkbox"
								name="persistent"
								value="true"
								bind:checked={$consentData.persistent}
								disabled={busy || expired || (hydrated && !allowRenewal)}
								class="size-5 shrink-0 rounded border-(--control-border) accent-primary not-checked:bg-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
							/>
							Maintenir l’accès jusqu’à révocation
						</Form.Label>
						<Form.Description class="ml-8">
							{#if hydrated && !allowRenewal}
								Ce choix nécessite le droit « Renouveler la connexion ».
							{:else}
								L’application pourra renouveler son accès même après votre déconnexion.
							{/if}
						</Form.Description>
					</div>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>
	{/if}
	{#if privateData}<Alert.Root appearance="inline" class="mt-5" role="note"
			><InfoIcon aria-hidden="true" /><Alert.Title>Des données d’étudiants sont concernées</Alert.Title
			><Alert.Description>
				{#if reviewed.scopes.includes('grades:read')}La lecture des notes peut couvrir toute une classe.{/if}
				Vérifiez les conditions de traitement des données privées par l’application.
				<a
					class="flex min-h-11 items-center underline underline-offset-4"
					href={resolve('/confidentialite#assistants-ia')}
					target="_blank"
					rel="noopener noreferrer">Données transmises aux applications (nouvel onglet)</a
				></Alert.Description
			></Alert.Root
		>{/if}
	<p class="mt-4 text-sm leading-normal text-muted-foreground">
		Vous pourrez retirer cet accès depuis « Applications connectées ».
	</p>
	<div role="status">
		{#if !$consentData.allRequested && automatic.length}
			<p class="mt-3 text-sm font-medium">
				Votre sélection ajoute automatiquement {automatic
					.map((scope) => '« ' + scopeDetails[scope].title + ' »')
					.join(', ')}.
			</p>
		{/if}
	</div>
	{#if issue}<Alert.Root variant="destructive" appearance="inline" class="mt-4" bind:ref={issueElement} tabindex={-1}
			><Alert.Title>Décision non confirmée</Alert.Title><Alert.Description>{issue}</Alert.Description></Alert.Root
		>{/if}
	<div class="consent-actions">
		<Button
			type="submit"
			name="accept"
			value="true"
			class="w-full wrap-anywhere"
			disabled={busy || expired}
			aria-busy={busy && $consentData.accept}
			>{busy && $consentData.accept ? 'Enregistrement…' : 'Autoriser ' + reviewed.name}</Button
		><Button
			type="submit"
			name="accept"
			value="false"
			variant="outline"
			disabled={busy || expired}
			aria-busy={busy && !$consentData.accept}>{busy && !$consentData.accept ? 'Refus en cours…' : 'Refuser'}</Button
		>
	</div>
</form>

<style>
	.permission-group + .permission-group {
		border-top: 1px solid var(--border);
	}
	.permission-group.enhanced {
		display: grid;
		grid-template-columns: 2.75rem minmax(0, 1fr);
		margin-inline-start: -0.5rem;
	}
	.group-toggle {
		display: flex;
		align-items: center;
		justify-content: center;
		align-self: start;
		min-height: 3.25rem;
		cursor: pointer;
	}
	.group-summary {
		display: flex;
		min-height: 3.25rem;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding-block: 0.5rem;
		cursor: pointer;
		list-style: none;
	}
	.group-summary::-webkit-details-marker {
		display: none;
	}
	.group-summary:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: 2px;
	}
	.permission-row {
		padding-bottom: 0.75rem;
	}
	.consent-actions {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-top: 1.5rem;
	}
	@media (min-width: 30rem) {
		.consent-actions {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(8rem, auto);
		}
	}
</style>
