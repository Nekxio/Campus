<script lang="ts">
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod as zod4 } from 'sveltekit-superforms/adapters/zod4';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import {
		oralScheduleCommandSchema,
		oralScheduleReceiptSchema,
		type OralWorkspaceData
	} from '#lib/domain/oral-defense.js';
	let {
		data,
		slotId,
		disabled,
		ondone
	}: { data: OralWorkspaceData; slotId: string; disabled: boolean; ondone: () => Promise<void> } = $props();
	const form = superForm(defaults(zod4(oralScheduleCommandSchema)), {
		id: 'oral-postpone',
		dataType: 'json',
		applyAction: 'never',
		invalidateAll: false,
		resetForm: false,
		taintedMessage: false
	});
	const transport = createFormActionTransport(form);
	let pending = $state(false);
	let errorMessage = $state('');
	let command = $state.raw<ReturnType<typeof oralScheduleCommandSchema.parse>>();
	const postpone = async (event: SubmitEvent) => {
		event.preventDefault();
		if (disabled || pending) return;
		pending = true;
		errorMessage = '';
		try {
			command ??= {
				requestId: crypto.randomUUID(),
				contextRevision: data.contextRevision,
				expectedRevision: data.schedule.revision,
				sessions: data.schedule.sessions.map((session) => ({
					...session,
					slots: session.slots.map((slot) => (slot.id === slotId ? { ...slot, postponed: true } : slot))
				}))
			};
			await transport.submit(page.url.pathname + '?/saveSchedule', command, oralScheduleReceiptSchema.parse);
			await ondone();
		} catch (cause) {
			if (cause instanceof TeachingRequestError && cause.decodedServerError && cause.status < 500) command = undefined;
			errorMessage = cause instanceof TeachingRequestError ? cause.message : 'Report non confirmé. Réessayez.';
		} finally {
			pending = false;
		}
	};
</script>

<form method="POST" action="?/saveSchedule" use:transport.enhance onsubmit={transport.handleSubmit(postpone)}>
	<Button type="submit" variant="ghost" disabled={disabled || pending}
		>{command && !pending ? 'Réessayer le report' : 'Reporter ce créneau'}</Button
	>
	{#if errorMessage}<p role="alert" class="text-sm text-destructive">{errorMessage}</p>{/if}
</form>
