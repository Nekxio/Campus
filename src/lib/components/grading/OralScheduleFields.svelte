<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { Writable } from 'svelte/store';
	import { arrayProxy, type SuperForm } from 'sveltekit-superforms';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import type { OralSession, OralSlot, OralWorkspaceData } from '#lib/domain/oral-defense.js';
	import { formatTeachingDate, formatTeachingTime } from '#lib/teaching/calendar.js';
	import {
		moveScheduleSlot,
		scheduleStartInstant,
		slotStartTimes,
		type OralScheduleDraft
	} from './OralScheduleDraft.js';

	let {
		form,
		roster,
		saved,
		onremove
	}: {
		form: SuperForm<OralScheduleDraft, string>;
		roster: OralWorkspaceData['roster'];
		saved: OralSession[];
		onremove: (description: string, remove: () => void) => void;
	} = $props();

	const { form: formData } = untrack(() => form);
	const sessions = arrayProxy(
		untrack(() => form),
		'sessions'
	);
	const names = $derived(new Map(roster.map((student) => [student.id, student.name])));
	const expanded = $state<Record<string, boolean>>({});

	const slotName = (slot: OralSlot) =>
		slot.kind === 'break'
			? 'Pause'
			: slot.studentIds.map((id) => names.get(id) ?? 'Étudiant retiré de la classe').join(', ') ||
				'Choisir les étudiants';

	const sessionName = (session: OralSession, index: number) => {
		const instant = scheduleStartInstant(session, saved);
		return instant ? `${formatTeachingDate(instant)} à ${formatTeachingTime(instant)}` : `Séance ${index + 1}`;
	};

	const addSession = async () => {
		const id = crypto.randomUUID();
		sessions.values.update((items) => [...items, { id, startsAt: '', slots: [] }]);
		await tick();
		document.getElementById(`oral-start-${id}`)?.focus();
	};

	const focusSlot = async (id: string) => {
		await tick();
		const details = document.getElementById(`oral-slot-${id}`);
		if (details instanceof HTMLDetailsElement) {
			details.open = true;
			details.querySelector('summary')?.focus();
		}
	};

	const addSlot = async (slots: Writable<OralSlot[]>, kind: OralSlot['kind']) => {
		const id = crypto.randomUUID();
		slots.update((items) => [
			...items,
			{ id, kind, studentIds: [], durationMinutes: kind === 'break' ? 5 : 15, postponed: false }
		]);
		await focusSlot(id);
	};

	const moveSlot = async (slotId: string, sessionId: string, position?: number) => {
		formData.update((input) => {
			moveScheduleSlot(input.sessions, slotId, sessionId, position);
			return input;
		});
		await focusSlot(slotId);
	};
</script>

{#each $formData.sessions as session, si (session.id)}
	{@const times = slotStartTimes(scheduleStartInstant(session, saved), session.slots)}
	{@const slots = arrayProxy(form, `sessions[${si}].slots` as const)}
	<section class="min-w-0 space-y-4 rounded-container bg-muted/50 p-3 sm:p-4" aria-label={sessionName(session, si)}>
		<div class="flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-1">
			<Form.Field {form} name={`sessions[${si}].startsAt`} class="w-full max-w-sm">
				<Form.Control id={`oral-start-${session.id}`}>
					{#snippet children({ props })}
						<Form.Label>Début de la séance</Form.Label>
						<Input
							{...props}
							type="datetime-local"
							class="min-h-11 max-w-full"
							bind:value={$formData.sessions[si].startsAt}
						/>
					{/snippet}
				</Form.Control>
				<Form.Description>Heure de Paris.</Form.Description>
				<Form.FieldErrors />
			</Form.Field>
			<Button
				type="button"
				variant="destructive-ghost"
				class="min-h-11"
				onclick={() =>
					onremove(
						`La séance « ${sessionName(session, si)} » et ses créneaux seront retirés du planning à l’enregistrement.`,
						() => sessions.values.update((items) => items.filter(({ id }) => id !== session.id))
					)}>Retirer la séance</Button
			>
		</div>
		{#each session.slots as slot, ki (slot.id)}
			{@const memberPath = `sessions[${si}].slots[${ki}].studentIds` as const}
			{@const members = arrayProxy(form, memberPath)}
			<details id={`oral-slot-${slot.id}`} bind:open={expanded[slot.id]} class="min-w-0 rounded-control bg-card">
				<summary class="min-h-11 cursor-pointer p-3 text-sm font-medium wrap-anywhere">
					<span class="tabular-nums"
						>{slot.postponed ? 'Reporté' : times[ki] ? formatTeachingTime(times[ki]!) : 'Horaire à préciser'}</span
					>
					· {slotName(slot)}{#if slot.durationMinutes > 0}
						· {slot.durationMinutes} min{/if}
				</summary>
				<div class="min-w-0 space-y-4 px-3 pb-3">
					{#if slot.kind === 'passage'}
						<Form.Fieldset {form} name={memberPath} tabindex={-1} aria-describedby={`oral-members-errors-${slot.id}`}>
							<Form.Legend>Étudiants du passage</Form.Legend>
							{#if expanded[slot.id]}
								{@const missing = slot.studentIds.filter((id) => !names.has(id))}
								<div class="grid min-w-0 gap-x-4 sm:grid-cols-2">
									{#each [...roster, ...missing.map( (id) => ({ id, name: 'Étudiant retiré de la classe' }) )] as student (student.id)}
										<Form.Control id={`oral-member-${slot.id}-${student.id}`}>
											{#snippet children({ props })}
												<div class="flex min-h-11 min-w-0 items-center gap-2">
													<Checkbox
														{...props}
														checked={slot.studentIds.includes(student.id)}
														disabled={slot.studentIds.length >= 200 && !slot.studentIds.includes(student.id)}
														onCheckedChange={(checked) =>
															members.values.update((ids) =>
																checked ? [...ids, student.id] : ids.filter((id) => id !== student.id)
															)}
													/>
													<Form.Label class="cursor-pointer py-2 wrap-anywhere">{student.name}</Form.Label>
												</div>
											{/snippet}
										</Form.Control>
									{:else}
										<p class="text-sm text-muted-foreground">La liste de classe est vide.</p>
									{/each}
								</div>
							{/if}
							{#if slot.studentIds.length >= 200}<Form.Description
									>La limite est de 200 étudiants par passage.</Form.Description
								>{/if}
							<Form.FieldErrors id={`oral-members-errors-${slot.id}`} />
						</Form.Fieldset>
					{/if}
					<Form.Field {form} name={`sessions[${si}].slots[${ki}].durationMinutes`} class="max-w-xs">
						<Form.Control id={`oral-duration-${slot.id}`}>
							{#snippet children({ props })}
								<Form.Label>Durée (minutes)</Form.Label>
								<Input
									{...props}
									type="number"
									inputmode="numeric"
									min={1}
									max={1440}
									step={1}
									class="min-h-11"
									value={Number.isFinite(slot.durationMinutes) ? slot.durationMinutes : undefined}
									oninput={(event) =>
										($formData.sessions[si].slots[ki].durationMinutes = event.currentTarget.valueAsNumber)}
								/>
							{/snippet}
						</Form.Control>
						<Form.Description>De 1 à 1 440 minutes.</Form.Description>
						<Form.FieldErrors />
					</Form.Field>
					<div class="flex flex-wrap gap-2">
						<Button
							type="button"
							variant="outline"
							class="min-h-11"
							disabled={ki === 0}
							onclick={() => moveSlot(slot.id, session.id, ki - 1)}>Monter</Button
						>
						<Button
							type="button"
							variant="outline"
							class="min-h-11"
							disabled={ki === session.slots.length - 1}
							onclick={() => moveSlot(slot.id, session.id, ki + 1)}>Descendre</Button
						>
						{#if slot.kind === 'passage'}
							<Button
								type="button"
								variant="outline"
								class="min-h-11"
								onclick={() => ($formData.sessions[si].slots[ki].postponed = !slot.postponed)}
								>{slot.postponed ? 'Reprogrammer ici' : 'Reporter sans date'}</Button
							>
						{/if}
					</div>
					{#if $formData.sessions.length > 1}
						<label for={`oral-move-${slot.id}`} class="block text-sm font-medium">Déplacer vers une autre séance</label>
						<NativeSelect
							id={`oral-move-${slot.id}`}
							class="w-full max-w-sm [&_select]:min-h-11"
							value=""
							onchange={(event) => {
								if (event.currentTarget.value) void moveSlot(slot.id, event.currentTarget.value);
							}}
						>
							<NativeSelectOption value="">Choisir une séance</NativeSelectOption>
							{#each $formData.sessions as destination, di (destination.id)}
								{#if destination.id !== session.id && destination.slots.length < 250}
									<NativeSelectOption value={destination.id}>{sessionName(destination, di)}</NativeSelectOption>
								{/if}
							{/each}
						</NativeSelect>
					{/if}
					<Button
						type="button"
						variant="destructive-ghost"
						class="min-h-11"
						onclick={() =>
							onremove('Ce créneau sera retiré du planning à l’enregistrement.', () =>
								slots.values.update((items) => items.filter(({ id }) => id !== slot.id))
							)}>Retirer le créneau</Button
					>
				</div>
			</details>
		{:else}
			<p class="text-sm text-muted-foreground">Aucun créneau pour cette séance.</p>
		{/each}
		<div class="flex flex-wrap gap-2">
			<Button
				type="button"
				variant="outline"
				class="min-h-11"
				disabled={session.slots.length >= 250 || !roster.length}
				onclick={() => addSlot(slots.values, 'passage')}>Ajouter un passage</Button
			>
			<Button
				type="button"
				variant="outline"
				class="min-h-11"
				disabled={session.slots.length >= 250}
				onclick={() => addSlot(slots.values, 'break')}>Ajouter une pause</Button
			>
		</div>
	</section>
{/each}
<Button
	type="button"
	variant="outline"
	class="min-h-11"
	disabled={$formData.sessions.length >= 100}
	onclick={addSession}>Ajouter une date</Button
>
