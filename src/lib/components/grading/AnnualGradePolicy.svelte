<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod4, zod4Client } from 'sveltekit-superforms/adapters';
	import { z } from 'zod';
	import {
		annualPolicyWriteSchema,
		gradePolicySchema,
		defaultGradePolicy,
		applyProjectDelay,
		type GradePolicy
	} from '#lib/domain/grade-policy.js';
	import { formatMark } from '#lib/domain/grade-calculation.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	let { year, initial }: { year: string; initial?: GradePolicy & { revision: number } } = $props();
	const start = untrack(() => ({
		academicYear: year,
		expectedRevision: initial?.revision ?? 0,
		pointsPerDay: initial?.pointsPerDay ?? defaultGradePolicy.pointsPerDay,
		limitDays: initial?.limitDays ?? defaultGradePolicy.limitDays,
		afterLimit: initial?.afterLimit ?? defaultGradePolicy.afterLimit
	}));
	const form = superForm(defaults(start, zod4(annualPolicyWriteSchema)), {
		id: 'annual-grade-policy',
		dataType: 'json',
		validators: zod4Client(annualPolicyWriteSchema),
		applyAction: 'never',
		invalidateAll: false,
		resetForm: false,
		taintedMessage: false
	});
	const { form: draft } = form;
	const transport = createFormActionTransport(form);
	const path = resolve('/enseignant/notation') + '?/savePolicy';
	let baseline = $state(JSON.stringify(start));
	let pending = $state(false);
	let message = $state('');
	let failed = $state(false);
	let conflict = $state(false);
	let sample = $state(15);
	let hydrated = $state(false);
	onMount(() => {
		hydrated = true;
	});
	const valid = $derived(annualPolicyWriteSchema.safeParse($draft).success);
	const days = $derived(
		valid ? [...new Set([0, 1, $draft.limitDays, $draft.limitDays + 1])].sort((a, b) => a - b) : []
	);
	const reload = async () => {
		await refreshAll();
		const latest = { ...start, ...(initial ?? defaultGradePolicy), expectedRevision: initial?.revision ?? 0 };
		const next = annualPolicyWriteSchema.parse({
			academicYear: latest.academicYear,
			expectedRevision: latest.expectedRevision,
			pointsPerDay: latest.pointsPerDay,
			limitDays: latest.limitDays,
			afterLimit: latest.afterLimit
		});
		form.reset({ data: next, newState: next });
		baseline = JSON.stringify(next);
		conflict = false;
		failed = false;
		message = 'Politique annuelle actualisée.';
	};
	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		if (pending || conflict) return;
		pending = true;
		try {
			const checked = await form.validateForm({ update: true });
			if (!checked.valid) return;
			failed = false;
			message = '';
			const saved = await transport.submit(
				path,
				checked.data,
				gradePolicySchema.extend({ revision: z.int().positive() }).parse
			);
			const next = { ...checked.data, expectedRevision: saved.revision };
			form.reset({ data: next });
			baseline = JSON.stringify(next);
			message = 'Politique annuelle enregistrée.';
			await refreshAll();
		} catch (cause) {
			failed = true;
			conflict = cause instanceof TeachingRequestError && cause.status === 409;
			message =
				cause instanceof TeachingRequestError
					? cause.message
					: 'Enregistrement non confirmé. Votre simulation est conservée.';
		} finally {
			pending = false;
		}
	};
</script>

<Sheet.Root>
	<Sheet.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				disabled={!hydrated}
				class="h-auto min-h-11 w-full justify-start text-start whitespace-normal"
			>
				Politique de retard · {year}
			</Button>
		{/snippet}
	</Sheet.Trigger>
	<Sheet.Content
		showCloseButton={!pending}
		escapeKeydownBehavior={pending ? 'ignore' : 'close'}
		interactOutsideBehavior={pending ? 'ignore' : 'close'}
		class="min-h-0 gap-0 overflow-hidden data-[side=right]:h-dvh data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
	>
		<Sheet.Header class="shrink-0 pr-16">
			<Sheet.Title>Politique de retard · {year}</Sheet.Title>
			<Sheet.Description>
				Ces paramètres s’appliquent aux projets en cours de toute l’année {year}. Les résultats finalisés et les
				exceptions individuelles sont conservés.
			</Sheet.Description>
		</Sheet.Header>
		<form
			method="POST"
			action={path}
			use:transport.enhance
			onsubmit={transport.handleSubmit(save)}
			aria-busy={pending}
			class="grid min-h-0 gap-4 overflow-y-auto overscroll-contain border-t px-4 py-4 sm:px-6"
		>
			<Form.Field {form} name="pointsPerDay"
				><Form.Control
					>{#snippet children({ props })}<Form.Label>Points retirés par jour</Form.Label><Input
							{...props}
							type="number"
							step="any"
							min={0}
							max={20}
							disabled={pending}
							bind:value={$draft.pointsPerDay}
						/>{/snippet}</Form.Control
				><Form.Description>De 0 à 20 points sur la note du projet.</Form.Description><Form.FieldErrors /></Form.Field
			>
			<Form.Field {form} name="limitDays"
				><Form.Control
					>{#snippet children({ props })}<Form.Label>Nombre de jours pénalisés</Form.Label><Input
							{...props}
							type="number"
							step={1}
							min={0}
							max={365}
							disabled={pending}
							bind:value={$draft.limitDays}
						/>{/snippet}</Form.Control
				><Form.Description>De 0 à 365 jours calendaires, à l’heure de Paris.</Form.Description><Form.FieldErrors
				/></Form.Field
			>
			<Form.Field {form} name="afterLimit"
				><Form.Control
					>{#snippet children({ props })}<Form.Label>Au-delà du seuil</Form.Label><NativeSelect.Root
							{...props}
							disabled={pending}
							bind:value={$draft.afterLimit}
							><NativeSelect.Option value="zero">Attribuer zéro au projet</NativeSelect.Option><NativeSelect.Option
								value="cap">Plafonner la pénalité</NativeSelect.Option
							></NativeSelect.Root
						>{/snippet}</Form.Control
				><Form.FieldErrors /></Form.Field
			>
			<label class="grid gap-1 text-sm font-medium"
				>Simuler depuis une note sur 20<Input type="number" min={0} max={20} step="any" bind:value={sample} /></label
			>
			{#if valid && Number.isFinite(sample) && sample >= 0 && sample <= 20}
				<dl class="flex flex-wrap gap-x-4 gap-y-2 bg-muted p-3 text-sm" aria-live="polite">
					{#each days as day (day)}<div>
							<dt>J+{day}</dt>
							<dd class="font-semibold tabular-nums">{formatMark(applyProjectDelay(sample, day, $draft).mark)} /20</dd>
						</div>{/each}
				</dl>
			{/if}
			<Button
				type="submit"
				variant="outline"
				class="min-h-11 justify-self-start whitespace-normal"
				disabled={pending || conflict || !valid || JSON.stringify($draft) === baseline}
				>Appliquer à l’année {year}</Button
			>
			{#if conflict}<Button type="button" variant="outline" class="min-h-11 justify-self-start" onclick={reload}
					>Recharger la politique enregistrée</Button
				>{/if}
			{#if message}<p role={failed ? 'alert' : 'status'} class="text-sm">{message}</p>{/if}
		</form>
	</Sheet.Content>
</Sheet.Root>
