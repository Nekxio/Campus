<script module lang="ts">
	import { studentNameSchema } from '#lib/domain/teaching.js';

	export function nameLimit(value: string) {
		// Zod counts Unicode code points after normalization. Keep the editable value intact.
		const length = Array.from(studentNameSchema.in.parse(value)).length;
		const max = studentNameSchema.out.maxLength!;
		const extra = length - max;
		const nearLimit = length >= max - 20;
		let hint = nearLimit ? `${length}/${max}` : `${max} caractères maximum`;
		if (extra > 0) hint += `. Retirez ${extra} caractère${extra > 1 ? 's' : ''}.`;
		return {
			hint,
			className: !nearLimit ? 'sr-only' : extra > 0 ? 'text-destructive' : undefined,
			exceeded: extra > 0
		};
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { fromStore } from 'svelte/store';
	import { formFieldProxy, type FormPathLeaves, type SuperForm } from 'sveltekit-superforms';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import type { ModuleEditorInput } from './module-editor-input.js';

	let {
		form,
		name,
		id,
		label,
		description = '',
		multiline = false,
		compact = false,
		readonly = false,
		required,
		limit,
		maxlength,
		type = 'text',
		options,
		element = false
	}: {
		form: SuperForm<ModuleEditorInput, string>;
		name: FormPathLeaves<ModuleEditorInput, string>;
		id: string;
		label: string;
		description?: string;
		multiline?: boolean;
		compact?: boolean;
		readonly?: boolean;
		required?: boolean;
		limit?: ReturnType<typeof nameLimit>;
		maxlength?: number;
		type?: 'text' | 'url' | 'datetime-local';
		options?: readonly { value: string; label: string }[];
		element?: boolean;
	} = $props();
	// Formsnap's snippet value uses a top-level lookup; the typed proxy resolves nested paths.
	// Recreate it when deleting an earlier row changes this field's array index.
	const proxy = $derived(
		formFieldProxy<ModuleEditorInput, FormPathLeaves<ModuleEditorInput, string>, string>(form, name)
	);
	const fieldValue = $derived(fromStore(proxy.value));
	const updateValue = (value: string) => {
		proxy.value.set(value);
	};
	const FieldComponent = $derived(element ? Form.ElementField : Form.Field);
	const isDescription = $derived(name === 'description');
	let expanded = $state(false);

	async function toggleDescription() {
		const field = document.getElementById(id);
		if (!(field instanceof HTMLTextAreaElement)) return;
		const { selectionStart, selectionEnd, selectionDirection } = field;
		expanded = !expanded;
		await tick();
		field.focus();
		field.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
	}

	const validateField = async () => {
		await form.validate(name, { update: 'errors' });
	};
</script>

<FieldComponent {form} {name} class="flex flex-col gap-2">
	{#snippet children({ errors })}
		<div class="flex flex-col gap-2" data-invalid={limit?.exceeded || errors.length > 0}>
			<Form.Control {id}>
				{#snippet children({ props })}
					{@const controlProps = {
						...props,
						'aria-required': required === undefined ? props['aria-required'] : required || undefined
					}}
					{#if isDescription}
						<div class="flex flex-wrap items-center justify-between gap-2">
							<Form.Label>{label} (optionnel)</Form.Label>
							<Button
								type="button"
								variant="link"
								aria-controls={id}
								aria-expanded={expanded}
								onclick={toggleDescription}
							>
								{expanded ? 'Réduire' : 'Agrandir'}
							</Button>
						</div>
					{:else}
						<Form.Label>{label}{required === false ? ' (optionnel)' : ''}</Form.Label>
					{/if}
					{#if options}
						<NativeSelect.Root
							{...controlProps}
							{name}
							{required}
							value={fieldValue.current}
							class="w-full"
							onchange={(event) => {
								updateValue(event.currentTarget.value);
								void validateField();
							}}
						>
							{#each options as option (option.value)}<NativeSelect.Option value={option.value}
									>{option.label}</NativeSelect.Option
								>{/each}
						</NativeSelect.Root>
					{:else if multiline}
						<Textarea
							{...controlProps}
							{name}
							value={fieldValue.current}
							{required}
							{maxlength}
							{readonly}
							class={isDescription
								? expanded
									? 'h-[70dvh] overflow-y-auto'
									: 'max-h-[min(12lh,45dvh)] overflow-y-auto'
								: compact
									? 'min-h-16'
									: 'min-h-28'}
							style={isDescription ? `min-height: min(${compact ? 4 : 7}rem, 45dvh)` : undefined}
							rows={compact ? 2 : undefined}
							oninput={(event) => updateValue(event.currentTarget.value)}
							onchange={validateField}
						/>
					{:else}
						<Input
							{...controlProps}
							aria-invalid={limit?.exceeded || props['aria-invalid']}
							{name}
							{type}
							value={fieldValue.current}
							{required}
							{maxlength}
							{readonly}
							oninput={(event) => updateValue(event.currentTarget.value)}
							onchange={validateField}
						/>
					{/if}
				{/snippet}
			</Form.Control>
			{#if limit}
				<Form.Description class={limit.className}>{limit.hint}</Form.Description>
			{:else if description}<Form.Description>{description}</Form.Description>{/if}
			<Form.FieldErrors />
		</div>
	{/snippet}
</FieldComponent>
