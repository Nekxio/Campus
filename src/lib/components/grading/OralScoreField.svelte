<script lang="ts">
	import { fromStore } from 'svelte/store';
	import { formFieldProxy, type SuperForm } from 'sveltekit-superforms';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import type { RubricAssessment } from '#lib/domain/grading.js';
	import type { OralDraft } from '#lib/grading/oral-passage.js';
	import { scoreInputError } from '#lib/grading/score-draft.js';

	let {
		form,
		studentIndex,
		studentName,
		lineIndex,
		line,
		absent,
		savedPoints,
		disabled,
		required,
		compact = false
	}: {
		form: SuperForm<OralDraft, string>;
		studentIndex: number;
		studentName: string;
		lineIndex: number;
		line: RubricAssessment['lines'][number];
		absent: boolean;
		savedPoints: number | null;
		disabled: boolean;
		required: boolean;
		compact?: boolean;
	} = $props();
	const path = $derived(`students[${studentIndex}].scores[${lineIndex}].points` as const);
	const field = $derived(formFieldProxy(form, path));
	const value = $derived(fromStore(field.value));
	const fullLabel = $derived(`${studentName} · ${line.label}`);
	const update = (raw: string) => {
		field.value.set(raw);
		const error = scoreInputError(raw, line.maxPoints);
		field.errors.set(error ? [error] : undefined);
	};
</script>

<Form.ElementField {form} name={path} class="min-w-0">
	{#snippet children({ errors })}
		<Form.Control id={`oral-score-${studentIndex}-${line.id}`}>
			{#snippet children({ props })}
				<div class={['score', { compact }]}>
					<div class={['min-w-0 wrap-anywhere', { 'sr-only': compact }]}>
						<Form.Label class="block leading-snug"><span class="sr-only">{studentName} · </span>{line.label}</Form.Label
						>
						{#if line.description && !compact}<p class="mt-1 text-sm whitespace-pre-line text-muted-foreground">
								{line.description}
							</p>{/if}
					</div>
					<div class="flex shrink-0 items-center gap-1.5">
						<Input
							{...props}
							aria-label={fullLabel}
							name={path}
							type="text"
							inputmode="numeric"
							autocomplete="off"
							value={absent ? (savedPoints?.toString() ?? '') : value.current}
							disabled={disabled || absent}
							aria-required={(required && !absent) || undefined}
							aria-invalid={(!absent && errors.length > 0) || undefined}
							class="h-11 w-16 px-1 text-center text-base tabular-nums"
							oninput={(event) => update(event.currentTarget.value)}
							onblur={() => form.validate(path, { update: 'errors' })}
						/>
						<span class="text-sm whitespace-nowrap text-muted-foreground tabular-nums" aria-hidden="true"
							>/ {line.maxPoints}</span
						>
					</div>
				</div>
			{/snippet}
		</Form.Control>
		<Form.Description class="sr-only"
			>Un entier entre 0 et {line.maxPoints} points. Un champ vide reste à évaluer.</Form.Description
		>
		{#if !absent && errors.length}<Form.FieldErrors class="mt-1 max-w-xs wrap-anywhere" />{/if}
	{/snippet}
</Form.ElementField>

<style>
	.score {
		display: flex;
		align-items: start;
		justify-content: space-between;
		gap: 0.75rem;
		min-width: 0;
	}
	.score.compact {
		justify-content: start;
	}
	@media (max-width: 26rem) {
		.score:not(.compact) {
			flex-direction: column;
			gap: 0.5rem;
		}
	}
</style>
