<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import ActionNotice from '#lib/components/ActionNotice.svelte';
	import AccountChangesGuard from '#lib/components/teacher/AccountChangesGuard.svelte';
	import PrivacyNotice from '#lib/components/legal/PrivacyNotice.svelte';
	import { onMount, tick, untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import { getInitials } from '#lib/profile.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import { profileSchema, type ProfileInput } from '#lib/domain/profile.js';

	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import WorkSurface from '#lib/components/shared/WorkSurface.svelte';
	import type { PageProps } from './$types';
	let { data, form: actionData }: PageProps = $props();
	let persistedName = $state(untrack(() => data.name));
	const profileForm = superForm<ProfileInput>(
		untrack(() => actionData?.form) ?? defaults({ name: untrack(() => data.name) }, zod4Client(profileSchema)),
		{
			id: 'teacher-profile',
			validators: zod4Client(profileSchema),
			dataType: 'form',
			applyAction: 'never',
			invalidateAll: false,
			resetForm: false,
			taintedMessage: false
		}
	);
	const { form: profileData, errors } = profileForm;
	const transport = createFormActionTransport(profileForm);
	const fieldError = $derived($errors.name?.[0] ?? '');
	const nameLength = $derived($profileData.name.trim().length);
	let issue = $state(untrack(() => actionData?.message ?? ''));
	let saved = $state(untrack(() => Boolean(actionData && 'receipt' in actionData)));
	let busy = $state(false);
	let saveUnconfirmed = $state(false);
	const canSave = $derived($profileData.name !== persistedName || saveUnconfirmed);
	let mounted = $state(false);
	let nameInput = $state<HTMLInputElement | null>(null);
	let issueElement = $state<HTMLDivElement | null>(null);
	onMount(() => {
		mounted = true;
	});

	const cancel = () => {
		$profileData.name = persistedName;
		errors.clear();
		issue = '';
		saved = false;
	};

	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		if (busy || !canSave) return;
		errors.clear();
		issue = '';
		saved = false;
		busy = true;
		const checked = await profileForm.validateForm({ update: true });
		if (!checked.valid) {
			busy = false;

			await tick();
			nameInput?.focus();
			return;
		}
		const submittedName = $profileData.name;
		try {
			const { name: savedName } = await transport.submit(
				'/enseignant/compte?/updateProfile',
				checked.data,
				profileSchema.parse
			);
			persistedName = savedName;
			saveUnconfirmed = false;
			if ($profileData.name === submittedName) $profileData.name = savedName;
			saved = true;
			try {
				await invalidateAll();
			} catch {
				issue = 'Nom enregistré, mais l’espace enseignant ne s’est pas actualisé. Rechargez la page.';
			}
		} catch (cause) {
			if (cause instanceof TeachingRequestError && cause.status === 422) {
				errors.set({ name: [cause.fields.name ?? 'Nom invalide.'] });
			} else {
				saveUnconfirmed = !(cause instanceof TeachingRequestError && cause.decodedServerError);
				issue =
					cause instanceof TeachingRequestError
						? cause.message
						: 'Le nom n’a pas pu être enregistré. Réessayez sans quitter la page.';
			}
		} finally {
			busy = false;
			await tick();
			if (fieldError) nameInput?.focus();
			else if (issue) issueElement?.focus();
		}
	};
</script>

<noscript
	>{#if saved}<p role="status">Votre nom a été enregistré.</p>{/if}</noscript
>
<ActionNotice message={saved && !issue ? 'Votre nom a été enregistré.' : ''} />

<PageHead title="Compte" description="Modifier le nom du profil et consulter les informations de connexion." />
<AccountChangesGuard
	dirty={canSave}
	pending={busy}
	title="Quitter les informations du compte ?"
	description={saveUnconfirmed
		? 'L’enregistrement de votre nom n’a pas pu être confirmé.'
		: 'Si vous quittez cette page, vous perdrez les modifications de votre nom.'}
/>

<WorkSurface element="div" class="account-dossier">
	<section aria-labelledby="profile-heading">
		<header>
			<span class="initials" aria-hidden="true">{getInitials(persistedName)}</span>
			<h2 id="profile-heading" tabindex="-1" class="panel-title">Informations personnelles</h2>
		</header>
		<form
			id="profile-form"
			method="POST"
			autocomplete="on"
			action="?/updateProfile"
			enctype="multipart/form-data"
			use:transport.enhance
			novalidate
			onsubmit={transport.handleSubmit(save)}
			onreset={(event) => {
				event.preventDefault();
				cancel();
			}}
			aria-busy={busy}
		>
			<Form.Field form={profileForm} name="name">
				<Form.Control id="profile-full-name">
					{#snippet children({ props })}
						<Form.Label>Nom et prénom</Form.Label>
						<Input
							{...props}
							name="name"
							type="text"
							autocomplete="name"
							bind:ref={nameInput}
							bind:value={$profileData.name}
							oninput={() => errors.clear()}
							onchange={() => profileForm.validate('name', { update: 'errors' })}
							required
						/>
					{/snippet}
				</Form.Control>
				<Form.Description id="profile-full-name-description" class="empty:hidden">
					{#if nameLength >= 90 && !fieldError}{nameLength} / 100 caractères{/if}
				</Form.Description>
				<Form.FieldErrors id="profile-full-name-error" />
			</Form.Field>
			{#if issue}
				<Alert.Root variant="destructive" bind:ref={issueElement} tabindex={-1}>
					<Alert.Title>Vérifiez l’enregistrement</Alert.Title>
					<Alert.Description>{issue}</Alert.Description>
				</Alert.Root>
			{/if}
			<div class="profile-actions">
				<Button type="reset" form="profile-form" variant="outline" disabled={busy}>Annuler</Button>
				<Button type="submit" form="profile-form" disabled={mounted && (busy || !canSave)}
					>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button
				>
			</div>
		</form>
	</section>
	<section aria-labelledby="access-heading" class="access-details">
		<header>
			<KeyRoundIcon class="size-5 text-primary" aria-hidden="true" />
			<h2 id="access-heading" tabindex="-1" class="panel-title">Accès</h2>
		</header>
		<dl>
			<div>
				<dt>Adresse e-mail</dt>
				<dd>{data.email}</dd>
			</div>
			<div>
				<dt>Rôle</dt>
				<dd>Enseignant</dd>
			</div>
			<div>
				<dt>Connexion</dt>
				<dd>Clé d’accès</dd>
			</div>
		</dl>
		<p class="mt-4 text-sm text-muted-foreground">L’e-mail et la clé d’accès ne se modifient pas ici.</p>
	</section>
</WorkSurface>
<PrivacyNotice>
	Campus utilise votre nom, votre e-mail et la partie publique de votre clé d’accès pour sécuriser votre compte. Aucune
	donnée biométrique ne lui est transmise.
</PrivacyNotice>

<style>
	:global(.account-dossier) {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.75rem;
		overflow-wrap: anywhere;
	}
	section {
		min-width: 0;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: flex-start;
		gap: 0.75rem;
		min-height: 2.75rem;
		margin-bottom: 1.25rem;
	}
	h2 {
		min-width: 0;
	}
	.initials {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.75rem;
		aspect-ratio: 1;
		background: var(--accent);
		color: var(--accent-foreground);
		font-weight: 650;
		border-radius: 50%;
	}
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-fields);
	}
	.profile-actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-label);
		flex-wrap: wrap;
	}
	@media (max-height: 31rem) {
		header {
			margin-bottom: 0.75rem;
		}
		form {
			gap: 0.5rem;
		}
	}
	@media (max-width: 37rem), (any-pointer: coarse) {
		.profile-actions :global([type='submit']) {
			flex: 1 1 8rem;
		}
	}
	.access-details {
		border-block-start: 1px solid var(--border);
		padding-block-start: 1rem;
	}
	dl {
		display: grid;
		gap: 0.8rem 1rem;
		font-size: 0.875rem;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	dl div:first-child {
		grid-column: 1 / -1;
	}
	dt {
		color: var(--muted-foreground);
	}
	dd {
		margin-block-start: 0.2rem;
		font-weight: 500;
	}
	@container account (max-width: 20rem) {
		dl,
		.profile-actions {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
		}
		.initials {
			display: none;
		}
	}
	@container account (min-width: 45rem) {
		:global(.account-dossier) {
			grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
			gap: clamp(2rem, 4cqi, 3rem);
		}
		.access-details {
			border-block-start: 0;
			padding-block-start: 0;
			padding-inline-start: clamp(2rem, 4cqi, 3rem);
			border-inline-start: 1px solid var(--border);
		}
	}
</style>
