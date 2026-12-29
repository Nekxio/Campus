<script lang="ts">
	import CalendarIcon from '@lucide/svelte/icons/calendar-days';
	import { beforeNavigate, goto } from '$app/navigation';
	import type { ResolvedPathname } from '$app/types';
	import { onMount, tick, untrack } from 'svelte';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod as zod4, zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import { z } from 'zod';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import {
		oralScheduleCommandSchema,
		oralScheduleReceiptSchema,
		oralSessionSchema,
		oralWorkspaceDataSchema,
		type OralScheduleCommand,
		type OralSession,
		type OralWorkspaceData
	} from '#lib/domain/oral-defense.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { formatTeachingDate, formatTeachingTime } from '#lib/teaching/calendar.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import {
		oralScheduleDraft,
		oralScheduleSessions,
		reconcileScheduleDraft,
		sameSchedule,
		scheduleDateError,
		scheduleStartInstant,
		slotStartTimes,
		type OralScheduleDraft
	} from './OralScheduleDraft.js';
	import OralScheduleFields from './OralScheduleFields.svelte';

	let {
		data,
		onopen
	}: { data: OralWorkspaceData; onopen: (ids: string[], durationMinutes?: number, slotId?: string) => void } = $props();
	const initial = untrack(() => data);
	let saved = $state.raw(initial.schedule);
	let roster = $state.raw(initial.roster);
	let contextRevision = $state(initial.contextRevision);
	const rosterNames = (students: OralWorkspaceData['roster']) =>
		new Map(students.map((student) => [student.id, student.name]));
	const names = $derived(rosterNames(roster));
	const schema = z
		.strictObject({
			sessions: z.array(oralSessionSchema.extend({ startsAt: z.string() })).max(100)
		})
		.superRefine(({ sessions }, ctx) => {
			sessions.forEach((session, si) => {
				if (!scheduleStartInstant(session, saved.sessions))
					ctx.addIssue({
						code: 'custom',
						path: ['sessions', si, 'startsAt'],
						message: scheduleDateError
					});
				session.slots.forEach((slot, ki) => {
					if (slot.studentIds.some((id) => !names.has(id)))
						ctx.addIssue({
							code: 'custom',
							path: ['sessions', si, 'slots', ki, 'studentIds'],
							message: 'Retirez les étudiants qui ne figurent plus dans la classe.'
						});
				});
			});
		});
	const form = superForm<OralScheduleDraft, string>(
		defaults<OralScheduleDraft, string>(oralScheduleDraft(initial.schedule.sessions), zod4(schema)),
		{
			id: 'oral-schedule',
			dataType: 'json',
			validators: zod4Client(schema),
			applyAction: 'never',
			invalidateAll: false,
			resetForm: false,
			taintedMessage: false,
			validationMethod: 'submit-only',
			scrollToError: 'off',
			autoFocusOnError: false
		}
	);
	const { form: formData, errors } = form;
	const transport = createFormActionTransport(form);
	const action = '?/saveSchedule';
	const savedDraft = $derived(oralScheduleDraft(saved.sessions));
	const dirty = $derived(!sameSchedule($formData.sessions, savedDraft.sessions));
	let editing = $state(false);
	let hydrated = $state(false);
	onMount(() => {
		hydrated = true;
	});
	let pending = $state(false);
	let retry = $state.raw<OralScheduleCommand | null>(null);
	let conflict = $state(false);
	let comparison = $state.raw<Pick<OralWorkspaceData, 'schedule' | 'contextRevision' | 'roster'> | null>(null);
	let problem = $state('');
	let status = $state('');
	let formElement = $state<HTMLFormElement>();
	let editButton = $state<HTMLButtonElement | null>(null);
	let confirmation = $state<{ title: string; description: string; label: string; action: () => void } | null>(null);
	let confirmOpen = $state(false);
	let allowNavigation = false;

	const confirm = (title: string, description: string, label: string, action: () => void) => {
		confirmation = { title, description, label, action };
		confirmOpen = true;
	};

	const reset = (sessions = oralScheduleDraft(saved.sessions).sessions) => {
		formData.set({ sessions }, { taint: 'untaint' });
		errors.set({});
		retry = null;
		conflict = false;
		comparison = null;
		problem = '';
	};

	const finishEditing = async () => {
		editing = false;
		await tick();
		editButton?.focus();
	};

	const cancel = () => {
		const discard = () => {
			if (comparison) {
				reconcile(false);
				return;
			}
			reset();
			status = '';
			void finishEditing();
		};
		if (dirty || retry)
			confirm(
				'Abandonner les modifications du planning ?',
				retry
					? 'La dernière demande a pu être enregistrée. Fermer le brouillon abandonne la vérification de son résultat.'
					: 'Le brouillon de planning sera fermé.',
				'Abandonner les modifications',
				discard
			);
		else discard();
	};

	const edit = async () => {
		status = '';
		editing = true;
		if (!saved.sessions.length) {
			const id = crypto.randomUUID();
			formData.set({ sessions: [{ id, startsAt: '', slots: [] }] });
			await tick();
			document.getElementById(`oral-start-${id}`)?.focus();
		} else {
			await tick();
			formElement?.querySelector<HTMLInputElement>('input')?.focus();
		}
	};

	const focusError = async () => {
		pending = false;
		await tick();
		const invalid = formElement?.querySelector<HTMLElement>('[aria-invalid="true"], fieldset[data-fs-error]');
		const details = invalid?.closest('details');
		if (details) details.open = true;
		(invalid ?? formElement?.querySelector<HTMLElement>('[role="alert"]'))?.focus();
	};

	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		if (pending || conflict || (!dirty && !retry)) return;
		pending = true;
		problem = '';
		try {
			let command = retry;
			if (!command) {
				const validated = await form.validateForm({ update: true, focusOnError: false });
				if (!validated.valid) {
					problem = 'Vérifiez les champs signalés avant d’enregistrer.';
					await focusError();
					return;
				}
				const parsed = oralScheduleCommandSchema.safeParse({
					requestId: crypto.randomUUID(),
					expectedRevision: saved.revision,
					contextRevision,
					sessions: oralScheduleSessions(validated.data.sessions, saved.sessions)
				});
				if (!parsed.success) {
					problem = parsed.error.issues[0].message;
					await focusError();
					return;
				}
				command = parsed.data;
				retry = command;
			}
			const captured = command;
			const receipt = await transport.submit(action, captured, (value) => {
				const receipt = oralScheduleReceiptSchema.parse(value);
				if (receipt.requestId !== captured.requestId || receipt.revision !== captured.expectedRevision + 1)
					throw new Error('Unexpected schedule receipt.');
				return receipt;
			});
			saved = { revision: receipt.revision, sessions: captured.sessions };
			reset();
			status = 'Planning enregistré.';
			await finishEditing();
		} catch (cause) {
			if (
				cause instanceof TeachingRequestError &&
				cause.decodedServerError &&
				cause.status >= 400 &&
				cause.status < 500
			) {
				retry = null;
				conflict = cause.status === 409;
				problem = conflict
					? 'Le planning ou la classe a changé depuis l’ouverture. Votre brouillon est conservé.'
					: cause.message;
			} else {
				problem = 'L’enregistrement reste à confirmer. Réessayez pour vérifier cette même demande.';
			}
			await focusError();
		} finally {
			pending = false;
		}
	};

	const compare = async () => {
		if (pending) return;
		pending = true;
		try {
			const current = await transport.submit('?/refreshPassage', { studentIds: [] }, (value) => {
				const workspace = oralWorkspaceDataSchema.parse(value);
				if (workspace.contextId !== initial.contextId || workspace.assessment.id !== initial.assessment.id)
					throw new Error('Unexpected oral workspace.');
				return workspace;
			});
			comparison = { schedule: current.schedule, contextRevision: current.contextRevision, roster: current.roster };
		} catch (cause) {
			problem =
				cause instanceof TeachingRequestError && cause.decodedServerError
					? `${cause.message} Votre brouillon est conservé.`
					: 'Impossible de charger la version enregistrée. Votre brouillon est conservé.';
		} finally {
			pending = false;
		}
	};

	const reconcile = (keepDraft: boolean) => {
		if (!comparison) return;
		const current = comparison;
		const merged = keepDraft
			? reconcileScheduleDraft(saved.sessions, current.schedule.sessions, $formData.sessions)
			: undefined;
		saved = current.schedule;
		roster = current.roster;
		contextRevision = current.contextRevision;
		reset(merged);
		status = keepDraft
			? 'Brouillon repris. Vérifiez les horaires avant d’enregistrer.'
			: 'Version enregistrée chargée.';
		if (!keepDraft) void finishEditing();
	};

	beforeNavigate((navigation) => {
		if (allowNavigation || (!dirty && !pending && !retry)) return;
		navigation.cancel();
		if (navigation.willUnload || !navigation.to || pending) return;
		const destination = (navigation.to.url.pathname +
			navigation.to.url.search +
			navigation.to.url.hash) as ResolvedPathname;
		confirm(
			'Quitter le planning ?',
			'Les modifications du planning en cours seront perdues.',
			'Quitter sans enregistrer',
			() => {
				allowNavigation = true;
				void goto(destination).finally(() => {
					allowNavigation = false;
				});
			}
		);
	});
</script>

{#snippet scheduleList(sessions: OralSession[], students: Map<string, string>, shortcuts = false)}
	{#each sessions.toSorted((a, b) => a.startsAt.localeCompare(b.startsAt)) as session (session.id)}
		{@const times = slotStartTimes(session.startsAt, session.slots)}
		<div class="min-w-0 space-y-1">
			<h3 class="text-sm font-semibold wrap-anywhere">
				{formatTeachingDate(session.startsAt, 'full')} · {formatTeachingTime(session.startsAt)}
			</h3>
			{#if session.slots.length}
				<ol class="divide-y divide-border">
					{#each session.slots as slot, index (slot.id)}
						<li class="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
							<div class="min-w-0 flex-1 basis-40 text-sm">
								<span class="font-medium wrap-anywhere" id={`oral-read-${slot.id}`}
									>{slot.kind === 'break'
										? 'Pause'
										: slot.studentIds.map((id) => students.get(id) ?? 'Étudiant retiré de la classe').join(', ')}</span
								>
								<span class="block text-muted-foreground tabular-nums"
									>{slot.postponed ? 'Reporté · à reprogrammer' : formatTeachingTime(times[index]!)} · {slot.durationMinutes}
									min</span
								>
							</div>
							{#if shortcuts && slot.kind === 'passage' && slot.studentIds.every((id) => students.has(id))}
								<Button
									type="button"
									variant="outline"
									class="min-h-11"
									aria-describedby={`oral-read-${slot.id}`}
									disabled={!hydrated}
									onclick={() => onopen([...slot.studentIds], slot.durationMinutes, slot.id)}>Ouvrir le passage</Button
								>
							{/if}
						</li>
					{/each}
				</ol>
			{:else}
				<p class="text-sm text-muted-foreground">Aucun créneau pour cette séance.</p>
			{/if}
		</div>
	{:else}
		<p class="text-sm text-muted-foreground">Aucun passage planifié.</p>
	{/each}
{/snippet}

<Sheet.Root>
	<Sheet.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				type="button"
				variant="outline"
				disabled={!hydrated}
				class="h-auto min-h-11 max-w-full justify-start text-start whitespace-normal"
				><CalendarIcon data-icon="inline-start" aria-hidden="true" />Planning indicatif{#if dirty}<span
						class="text-sm font-normal text-muted-foreground">Brouillon modifié</span
					>{/if}</Button
			>
		{/snippet}
	</Sheet.Trigger>
	<Sheet.Content
		showCloseButton={!pending}
		escapeKeydownBehavior={pending ? 'ignore' : 'close'}
		interactOutsideBehavior={pending ? 'ignore' : 'close'}
		class="min-h-0 gap-0 overflow-hidden data-[side=right]:h-dvh data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
	>
		<Sheet.Header class="shrink-0 pr-16">
			<Sheet.Title>Planning indicatif</Sheet.Title>
			<Sheet.Description>Horaires privés, à l’heure de Paris. L’ordre de passage reste libre.</Sheet.Description>
		</Sheet.Header>
		<div class="min-h-0 min-w-0 space-y-4 overflow-y-auto overscroll-contain border-t px-4 py-4 sm:px-6">
			{#if status}<p role="status" class="text-sm">{status}</p>{/if}
			{#if editing}
				<form
					method="POST"
					{action}
					bind:this={formElement}
					use:transport.enhance
					onsubmit={transport.handleSubmit(save)}
					novalidate
					aria-busy={pending}
					class="min-w-0 space-y-4"
				>
					{#if problem}
						<p role="alert" tabindex="-1" class="text-sm text-destructive">{problem}</p>
					{/if}
					{#if conflict}
						<div class="min-w-0 space-y-3 rounded-control border border-border p-3">
							{#if comparison}
								<h3 class="font-semibold">Planning actuellement enregistré</h3>
								{@render scheduleList(comparison.schedule.sessions, rosterNames(comparison.roster))}
								<p class="text-sm text-muted-foreground">
									Reprendre votre brouillon conserve les séances que vous avez modifiées. Les autres séances suivent la
									version enregistrée.
								</p>
								<div class="flex flex-wrap gap-2">
									<Button type="button" variant="outline" class="min-h-11" onclick={() => reconcile(true)}
										>Reprendre mon brouillon</Button
									>
									<Button
										type="button"
										variant="outline"
										class="h-auto min-h-11 whitespace-normal"
										onclick={() =>
											confirm(
												'Remplacer le brouillon ?',
												'La version enregistrée remplacera vos modifications.',
												'Remplacer le brouillon',
												() => reconcile(false)
											)}>Utiliser la version enregistrée</Button
									>
								</div>
							{:else}
								<Button
									type="button"
									variant="outline"
									class="h-auto min-h-11 whitespace-normal"
									disabled={pending}
									onclick={compare}>{pending ? 'Chargement…' : 'Comparer avec le planning enregistré'}</Button
								>
							{/if}
						</div>
					{/if}
					<fieldset disabled={pending || !!retry} class="min-w-0 space-y-4">
						<legend class="sr-only">Séances et créneaux</legend>
						<OralScheduleFields
							{form}
							{roster}
							saved={saved.sessions}
							onremove={(description, remove) =>
								confirm('Retirer du planning ?', description, 'Retirer du brouillon', remove)}
						/>
					</fieldset>
					<div class="flex flex-wrap items-center gap-2">
						<Button
							type="submit"
							disabled={pending || conflict || (!dirty && !retry)}
							class="h-auto min-h-11 grow whitespace-normal"
							>{pending && !conflict
								? 'Enregistrement…'
								: retry
									? 'Réessayer l’enregistrement'
									: 'Enregistrer le planning'}</Button
						>
						<Button type="button" variant="ghost" class="min-h-11" disabled={pending} onclick={cancel}>Annuler</Button>
					</div>
				</form>
			{:else}
				{@render scheduleList(saved.sessions, names, true)}
				<Button bind:ref={editButton} type="button" variant="outline" class="min-h-11" onclick={edit}
					>{saved.sessions.length ? 'Modifier le planning' : 'Ajouter une date'}</Button
				>
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>

<AlertDialog.Root bind:open={confirmOpen}>
	<AlertDialog.Content class="max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] overflow-y-auto">
		<AlertDialog.Header>
			<AlertDialog.Title>{confirmation?.title}</AlertDialog.Title>
			<AlertDialog.Description>{confirmation?.description}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-11">Revenir au planning</AlertDialog.Cancel>
			<AlertDialog.Action
				class="min-h-11"
				onclick={() => {
					confirmOpen = false;
					confirmation?.action();
				}}>{confirmation?.label}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
