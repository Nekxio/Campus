<script lang="ts">
	import { notify } from '#lib/client/notifications.js';
	import { formatLessonDate } from '#lib/teaching/calendar.js';
	import { tick, untrack } from 'svelte';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { resolve } from '$app/paths';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { revocationReceiptSchema } from '#lib/teaching/action-responses.js';
	import { defaults, superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import WorkSurface from '#lib/components/shared/WorkSurface.svelte';
	import { revokeConsentSchema, scopeDetails, type RevokeConsent } from '#lib/domain/remote-mcp.js';
	import type { listApplications } from '#lib/server/mcp/consent.js';
	let {
		application,
		latestActivity,
		initialForm,
		initialIssue = '',
		initialStale = false,
		onRefresh,
		onRevoked
	}: {
		application: Awaited<ReturnType<typeof listApplications>>[number];
		latestActivity?: string;
		initialForm?: SuperValidated<RevokeConsent>;
		initialIssue?: string;
		initialStale?: boolean;
		onRefresh: () => Promise<void>;
		onRevoked: (name: string) => Promise<void>;
	} = $props();
	const reviewed = untrack(() => application);
	const revokeForm = superForm<RevokeConsent>(
		untrack(() => initialForm) ??
			defaults({ id: reviewed.id, reviewedVersion: reviewed.reviewedVersion }, zod4Client(revokeConsentSchema)),
		{
			id: 'revoke-' + reviewed.id,
			validators: zod4Client(revokeConsentSchema),
			dataType: 'form',
			invalidateAll: false,
			applyAction: 'never',
			resetForm: false,
			taintedMessage: false
		}
	);
	const transport = createFormActionTransport(revokeForm);
	const { form: revokeData } = revokeForm;
	let confirmation = $state(untrack(() => !!initialIssue));
	let busy = $state(false);
	let stale = $state(untrack(() => initialStale));
	let issue = $state(untrack(() => initialIssue));
	let issueElement = $state<HTMLDivElement | null>(null);
	let formElement = $state<HTMLFormElement | null>(null);
	let keepButton = $state<HTMLAnchorElement | null>(null);
	let revokeButton = $state<HTMLElement | null>(null);
	const toggleConfirmation = async (event: MouseEvent) => {
		event.preventDefault();
		if (busy) return;
		confirmation = !confirmation;
		await tick();
		if (confirmation) keepButton?.focus();
	};
	const cancel = async () => {
		confirmation = false;
		if (!stale) issue = '';
		await tick();
		revokeButton?.focus();
	};
	const escape = (event: KeyboardEvent) => {
		if (event.key === 'Escape' && confirmation && !busy && formElement?.contains(document.activeElement)) {
			event.preventDefault();
			void cancel();
		}
	};
	const revoke = async (event: SubmitEvent) => {
		event.preventDefault();
		if (busy || stale) return;
		busy = true;
		const checked = await revokeForm.validateForm({ update: true });
		if (!checked.valid) {
			busy = false;
			issue = 'Confirmation invalide. Actualisez l’autorisation.';
			await tick();
			issueElement?.focus();
			return;
		}
		issue = '';
		try {
			await transport.submit(
				'/enseignant/applications?/revokeApplication',
				checked.data,
				revocationReceiptSchema.parse
			);
			await onRevoked(reviewed.name);
		} catch (cause) {
			stale = cause instanceof TeachingRequestError && cause.status === 409;
			issue = stale
				? 'Cette autorisation a changé. Actualisez avant de décider.'
				: cause instanceof Error && !(cause instanceof TypeError) && !(cause instanceof SyntaxError)
					? cause.message
					: 'La révocation n’a pas pu être confirmée. Réessayez.';

			busy = false;
			await tick();
			issueElement?.focus();
		}
	};
	const refreshAuthorization = async () => {
		if (busy) return;
		busy = true;
		try {
			await onRefresh();
			stale = false;
			await cancel();
			notify('Autorisation actualisée.', 'info');
		} catch {
			issue = 'Actualisation impossible. L’autorisation examinée est conservée ; réessayez.';

			await tick();
			issueElement?.focus();
		} finally {
			busy = false;
		}
	};
	const grantedAt = formatLessonDate(reviewed.createdAt);
</script>

<svelte:window onkeydown={escape} />
<WorkSurface class="application-grant" aria-label={'Autorisation de l’application « ' + reviewed.name + ' »'}>
	<header class="grant-header">
		<div class="min-w-0">
			<h3 class="panel-title">{reviewed.name}</h3>
			<p class="text-xs text-muted-foreground">Nom déclaré par l’application</p>
		</div>
		<Badge variant="secondary">Autorisation accordée</Badge>
	</header>
	<div class="mt-3 supporting-text">
		<p>Accordée le <time datetime={reviewed.createdAt}>{grantedAt}</time></p>
		{#if latestActivity}
			<p>Dernière action le <time datetime={latestActivity}>{formatLessonDate(latestActivity)}</time></p>
		{/if}
	</div>
	<details class="grant-permissions group" open={reviewed.scopes.length <= 4}>
		<summary class="item-title">
			Droits accordés ({reviewed.scopes.length})
			<ChevronDownIcon
				class="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
				aria-hidden="true"
			/>
		</summary>
		<dl>
			{#each reviewed.scopes as scope (scope)}<div>
					<dt>{scopeDetails[scope].title}</dt>
					<dd>
						{#if scope === 'offline_access'}
							{reviewed.persistent
								? 'Renouvellement autorisé après la fin de la session, jusqu’à révocation.'
								: 'Renouvellement limité à la session d’origine.'}
						{:else}
							{scopeDetails[scope].description}
						{/if}
					</dd>
				</div>{/each}
		</dl>
	</details>
	<details bind:open={confirmation} class="grant-confirmation">
		<summary
			class={cn(buttonVariants({ variant: 'destructive-outline' }), 'grant-summary')}
			onclick={toggleConfirmation}
			hidden={confirmation}
			bind:this={revokeButton}
		>
			Révoquer l’accès
		</summary>
		<form
			method="POST"
			action="?/revokeApplication"
			novalidate
			enctype="multipart/form-data"
			aria-busy={busy}
			bind:this={formElement}
			use:transport.enhance
			onsubmit={transport.handleSubmit(revoke)}
		>
			<input type="hidden" name="id" value={$revokeData.id} />
			<input type="hidden" name="reviewedVersion" value={$revokeData.reviewedVersion} />
			<input type="hidden" name="__superform_id" value={'revoke-' + reviewed.id} />
			<h4 class="mb-2 item-title">Révoquer l’accès de l’application « {reviewed.name} » ?</h4>
			<p class="supporting-text">
				L’application perdra ses droits. Vous garderez vos cours, vos notes et votre session Campus.
			</p>
			{#if issue}<Alert.Root variant="destructive" class="mt-4" bind:ref={issueElement} tabindex={-1}
					><Alert.Title>Révocation non confirmée</Alert.Title><Alert.Description>{issue}</Alert.Description></Alert.Root
				>{/if}
			<div class="grant-actions">
				<Button
					href={resolve('/enseignant/applications')}
					variant="outline"
					onclick={(event) => {
						event.preventDefault();
						void cancel();
					}}
					disabled={busy}
					bind:ref={keepButton}>Conserver l’accès</Button
				>{#if stale}<Button
						href={resolve('/enseignant/applications')}
						variant="outline"
						disabled={busy}
						onclick={(event) => {
							event.preventDefault();
							void refreshAuthorization();
						}}>Actualiser l’autorisation</Button
					>{:else}<Form.Button variant="destructive" disabled={busy} aria-busy={busy}
						>{busy ? 'Révocation…' : 'Révoquer l’accès'}</Form.Button
					>{/if}
			</div>
		</form>
	</details>
</WorkSurface>

<style>
	:global(.application-grant) {
		container: grant / inline-size;
	}
	.grant-header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
	}
	.grant-permissions {
		margin-block: 1rem;
		padding-top: 0.25rem;
		border-top: 1px solid var(--border);
	}
	.grant-permissions summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		min-height: 44px;
		color: var(--primary);
	}
	dl {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
		gap: 0.875rem 1.25rem;
		margin-top: 0.375rem;
		overflow-wrap: anywhere;
	}
	dt {
		font-size: 0.875rem;
		font-weight: 500;
	}
	dd {
		margin-top: 0.25rem;
		color: var(--muted-foreground);
		font-size: 0.875rem;
		line-height: 1.6;
	}
	summary {
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	.grant-confirmation::details-content {
		transition: none;
	}
	.grant-confirmation form {
		padding: 1rem;
		border-radius: var(--radius-control);
		background: var(--muted);
	}
	.grant-actions {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
		gap: 0.5rem;
		margin-top: 1rem;
	}
	@container grant (max-width: 26rem) {
		.grant-summary {
			width: 100%;
		}
	}
</style>
