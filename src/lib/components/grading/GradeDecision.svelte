<script lang="ts">
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import type { ResolvedPathname } from '$app/types';
	import { resolve } from '$app/paths';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod as zod4 } from 'sveltekit-superforms/adapters/zod4';
	import { gradeDecisionSchema, gradeDecisionReceiptSchema } from '#lib/domain/grade-policy.js';
	import { blockingCorrectionQueue, gradeExportStatus } from '#lib/domain/grade-export.js';
	import type { GradeGridData } from '#lib/domain/grading.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	let { data, blockersHref }: { data: GradeGridData; blockersHref: ResolvedPathname } = $props();
	let open = $state(false);
	const form = superForm(defaults(zod4(gradeDecisionSchema)), {
		id: 'grade-decision',
		dataType: 'json',
		applyAction: 'never',
		invalidateAll: false,
		resetForm: false,
		taintedMessage: false
	});
	const transport = createFormActionTransport(form);
	const path = resolve('/enseignant/notation') + '?/gradeDecision';
	let command = $state.raw<ReturnType<typeof gradeDecisionSchema.parse>>();
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	let pending = $state(false);
	let errorMessage = $state('');
	let message = $state('');
	const context = $derived(data.rubric?.contexts.find((item) => item.id === data.contextId));
	const frozen = $derived(data.finalization?.finalizedAt);
	const title = $derived(frozen ? 'Résultats finalisés' : 'Finalisation des résultats');
	const status = $derived(gradeExportStatus(data));
	const prepare = () => {
		if (!data.contextId || !data.reviewToken) return;
		command = {
			contextId: data.contextId,
			reviewToken: data.reviewToken,
			action: frozen ? 'reopen' : 'finalize',
			requestId: crypto.randomUUID()
		};
		errorMessage = '';
		message = '';
	};
	const decide = async (event: SubmitEvent) => {
		event.preventDefault();
		if (!command || pending) return;
		pending = true;
		errorMessage = '';
		try {
			const receipt = await transport.submit(path, command, gradeDecisionReceiptSchema.parse);
			command = undefined;
			message = receipt.finalizedAt
				? 'Résultats finalisés pour toute la classe.'
				: 'Notation rouverte pour cette classe.';
			await refreshAll();
		} catch (cause) {
			errorMessage =
				cause instanceof TeachingRequestError ? cause.message : 'Décision non confirmée. Réessayez la même demande.';
			if (cause instanceof TeachingRequestError && cause.decodedServerError && cause.status === 409) {
				command = undefined;
				await refreshAll();
			}
		} finally {
			pending = false;
		}
	};
</script>

<Sheet.Root bind:open>
	<Sheet.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				disabled={!ready}
				class="h-auto min-h-11 w-full justify-start text-start whitespace-normal"
			>
				{title}
			</Button>
		{/snippet}
	</Sheet.Trigger>
	<Sheet.Content
		showCloseButton={!pending}
		escapeKeydownBehavior={pending ? 'ignore' : 'close'}
		interactOutsideBehavior={pending ? 'ignore' : 'close'}
		class="min-h-0 gap-0 overflow-hidden data-[side=right]:h-dvh data-[side=right]:w-full data-[side=right]:sm:max-w-md"
	>
		<Sheet.Header class="shrink-0 pr-16">
			<Sheet.Title>{title}</Sheet.Title>
			<Sheet.Description>
				<span class="mb-2 block font-medium wrap-anywhere text-foreground"
					>{data.rubric?.module.title} · {context?.className} · {context?.academicYear}</span
				>
				{#if frozen}
					Arrêtés le {new Date(frozen).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })} avec le barème révision
					{data.rubric?.module.revision}. Les PDF reprennent ces résultats.
				{:else}
					Résultats complets pour {status.complete} / {status.total} étudiant{status.total > 1 ? 's' : ''}. La
					finalisation fige les notes, le barème et la politique de retard de cette classe.
				{/if}
			</Sheet.Description>
		</Sheet.Header>
		<form
			class="grid min-h-0 gap-3 overflow-y-auto overscroll-contain px-4 pb-6 text-sm sm:px-6"
			method="POST"
			action={path}
			use:transport.enhance
			onsubmit={transport.handleSubmit(decide)}
			aria-busy={pending}
		>
			{#if command}
				<p>
					{command.action === 'reopen'
						? 'Rouvrir rend la notation modifiable. Les prochains exports utiliseront les corrections et les règles courantes.'
						: 'Confirmez les résultats de toute la classe, y compris ceux des étudiants masqués par un filtre.'}
				</p>
				<div class="flex flex-wrap gap-2">
					<Button type="submit" class="min-h-11" disabled={pending}>{pending ? 'Enregistrement…' : 'Confirmer'}</Button
					><Button
						type="button"
						variant="ghost"
						class="min-h-11"
						disabled={pending}
						onclick={() => (command = undefined)}>Annuler</Button
					>
				</div>
			{:else}
				{#if !frozen && !status.ready}
					{#if blockingCorrectionQueue(data, status).length}
						<p>Complétez les évaluations en attente avant de finaliser les résultats de la classe.</p>
						<Button href={blockersHref} onclick={() => (open = false)}>Voir les corrections en attente</Button>
					{:else}
						<p>{status.reason}</p>
					{/if}
				{/if}
				<Button
					type="button"
					variant="outline"
					class="min-h-11 justify-self-start whitespace-normal"
					disabled={!ready || !data.reviewToken || (!frozen && !status.ready)}
					onclick={prepare}>{frozen ? 'Rouvrir la notation' : 'Finaliser la classe'}</Button
				>{/if}
			{#if errorMessage}<p role="alert" class="text-destructive">{errorMessage}</p>{/if}
			{#if message}<p role="status">{message}</p>{/if}
		</form>
	</Sheet.Content>
</Sheet.Root>
