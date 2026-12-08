<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import { defaults, setError, superForm, type FormPathLeavesWithErrors } from 'sveltekit-superforms';
	import { zod4, zod4Client } from 'sveltekit-superforms/adapters';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { assessmentStatusLabels } from '#lib/domain/grading.js';
	import {
		oralGradeCommandSchema,
		oralGradeReceiptSchema,
		oralWorkspaceDataSchema,
		type OralGradeCommand,
		type OralGradeReceipt,
		type OralWorkspaceData
	} from '#lib/domain/oral-defense.js';
	import {
		buildOralCommand,
		makeOralDraft,
		makeOralDraftSchema,
		oralOutcomeNames,
		reconcileOralDraft,
		type OralDraft,
		type ReconciliationChoices
	} from '#lib/grading/oral-passage.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import OralScoring from './OralScoring.svelte';
	import type { oralSequence } from '#lib/grading/oral-sequence.js';
	import OralPostpone from './OralPostpone.svelte';
	import OralTimer from './OralTimer.svelte';

	let {
		data,
		durationMinutes,
		chooser,
		order,
		onnext,
		onpostponed,
		onfinish
	}: {
		data: OralWorkspaceData;
		durationMinutes?: number;
		chooser: Snippet;
		order: ReturnType<typeof oralSequence>;
		onnext: () => Promise<unknown>;
		onpostponed: () => Promise<void>;
		onfinish: (receipt: OralGradeReceipt, advance?: boolean) => Promise<void>;
	} = $props();
	const initial = untrack(() => data);
	let source = $state.raw(initial);
	const schema = makeOralDraftSchema(() => source);
	const form = superForm<OralDraft, string>(defaults(makeOralDraft(initial), zod4(schema)), {
		id: 'oral-passage',
		dataType: 'json',
		validators: zod4Client(schema),
		applyAction: 'never',
		invalidateAll: false,
		resetForm: false,
		taintedMessage: false,
		validationMethod: 'submit-only',
		scrollToError: 'off',
		autoFocusOnError: false
	});
	const transport = createFormActionTransport(form);
	const { form: draft, allErrors } = form;
	const changed = $derived(buildOralCommand(source, $draft, '').students);
	const outcomes = $derived(oralOutcomeNames(source.participants, changed));
	const graded = $derived(outcomes.graded.length);
	const baseline = $derived(JSON.stringify(makeOralDraft(source)));
	const dirty = $derived(JSON.stringify($draft) !== baseline);
	const submitLabel = $derived(
		graded
			? source.participants.length === 1
				? 'Valider la note'
				: `Valider ${graded} note${graded > 1 ? 's' : ''} et enregistrer le passage`
			: outcomes.updated.length || outcomes.absent.length
				? 'Enregistrer le passage'
				: 'Enregistrer pour y revenir'
	);
	const names = $derived(
		source.participants.length < 4
			? source.participants.map((student) => student.name).join(', ')
			: `${source.participants.length} étudiants`
	);
	const actionPath = $derived(page.url.pathname);
	let pending = $state(false);
	let conflict = $state(false);
	let captured = $state.raw<OralGradeCommand>();
	let acknowledged = $state.raw<OralGradeReceipt>();
	let latest = $state.raw<OralWorkspaceData>();
	let choices = $state<ReconciliationChoices>({});
	const comparison = $derived(latest ? reconcileOralDraft(source, $draft, latest, choices) : null);
	let message = $state('');
	let reviewNotice = $state('');
	let errorArea = $state<HTMLDivElement>();
	let reviewHeading = $state<HTMLHeadingElement>();
	let destination = $state<ResolvedPathname>(resolve('/enseignant/notation'));
	let leaveOpen = $state(false);
	let leaving = false;
	let advanceAfterSave = false;
	let rosterOpen = $state(false);
	let rosterTrigger = $state<HTMLButtonElement | null>(null);
	let rosterHeading = $state<HTMLHeadingElement>();
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	const locked = $derived(!ready || pending || conflict || !!captured || !!acknowledged);
	const focusError = async () => {
		await tick();
		errorArea?.focus();
	};
	const errorLabel = (path: string) => {
		const parts = /^students\[(\d+)\](?:\.scores\[(\d+)\])?/.exec(path);
		if (!parts) return '';
		return [source.participants[Number(parts[1])]?.name, parts[2] && source.assessment.lines[Number(parts[2])]?.label]
			.filter(Boolean)
			.join(' · ');
	};
	const fitDesktopPassage = (node: HTMLDivElement) => {
		const measure = () => {
			const top = node.getBoundingClientRect().top + window.scrollY;
			node.style.setProperty('--oral-passage-height', `${Math.max(0, window.innerHeight - top - 8)}px`);
		};
		const observer = new ResizeObserver(measure);
		if (node.previousElementSibling) observer.observe(node.previousElementSibling);
		window.addEventListener('resize', measure);
		measure();
		return () => {
			observer.disconnect();
			window.removeEventListener('resize', measure);
		};
	};
	const showRoster = async () => {
		rosterOpen = !rosterOpen;
		await tick();
		if (rosterOpen) rosterHeading?.focus();
		else rosterTrigger?.focus();
	};
	beforeNavigate((navigation) => {
		if (leaving || (!dirty && !pending && !captured && !conflict)) return;
		navigation.cancel();
		if (!navigation.to || navigation.willUnload) return;
		const { pathname, search, hash } = navigation.to.url;
		destination = (pathname + search + hash) as ResolvedPathname;
		leaveOpen = true;
	});
	const leave = async () => {
		if (pending || !destination) return;
		leaveOpen = false;
		leaving = true;
		try {
			await goto(destination);
		} catch {
			message = 'Impossible d’ouvrir cette page. Vos saisies sont conservées.';
			await focusError();
		} finally {
			leaving = false;
		}
	};
	const finish = async (receipt: OralGradeReceipt) => {
		leaving = true;
		try {
			await onfinish(receipt, advanceAfterSave);
		} catch {
			message = 'Passage enregistré. Rouvrez la liste des passages pour continuer.';
			await focusError();
		} finally {
			leaving = false;
		}
	};
	const applyErrors = (fields: Record<string, string>, command?: OralGradeCommand) => {
		const snapshot = form.capture();
		for (const [key, message] of Object.entries(fields)) {
			const parts = key.match(/^students\.(\d+)\.(.+)$/);
			if (!parts || !command) continue;
			const studentId = command.students[Number(parts[1])]?.studentId;
			const row = $draft.students.findIndex((student) => student.studentId === studentId);
			if (row < 0) continue;
			const path = `students[${row}].${parts[2].replace(/\.(\d+)(?=\.|$)/g, '[$1]')}`;
			setError(snapshot, path as FormPathLeavesWithErrors<OralDraft>, message, { overwrite: true });
		}
		form.errors.set(snapshot.errors);
	};
	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		if (pending || conflict || acknowledged || (!captured && !changed.length)) return;
		pending = true;
		message = '';
		reviewNotice = '';
		try {
			if (!captured) {
				advanceAfterSave = event.submitter instanceof HTMLButtonElement && event.submitter.value === 'next';
				const result = await form.validateForm({ update: true, focusOnError: false });
				if (!result.valid) {
					message = 'Vérifiez les critères signalés. Les saisies de tout le passage sont conservées.';
					await focusError();
					return;
				}
				captured = oralGradeCommandSchema.parse(buildOralCommand(source, result.data, crypto.randomUUID()));
			}
			const command = captured;
			const receipt = await transport.submit(actionPath + '?/savePassage', command, (value) => {
				const saved = oralGradeReceiptSchema.parse(value);
				if (saved.requestId !== command.requestId) throw new Error('Unexpected receipt');
				return saved;
			});
			acknowledged = receipt;
			captured = undefined;
			await finish(receipt);
		} catch (cause) {
			if (
				cause instanceof TeachingRequestError &&
				cause.decodedServerError &&
				cause.status >= 400 &&
				cause.status < 500
			) {
				conflict = cause.status === 409;
				applyErrors(cause.fields, captured);
				captured = undefined;
				message = conflict ? `${cause.message} Vos saisies sont conservées.` : cause.message;
			} else {
				message = captured
					? 'Enregistrement non confirmé. Réessayez pour vérifier ou terminer le même enregistrement.'
					: 'La fiche contient une valeur invalide. Vérifiez les champs avant d’enregistrer.';
			}
			await focusError();
		} finally {
			pending = false;
		}
	};
	const refresh = async () => {
		if (pending || !conflict) return;
		pending = true;
		try {
			const ids = source.participants.map((person) => person.id);
			const current = await transport.submit(
				actionPath + '?/refreshPassage',
				{ studentIds: ids },
				oralWorkspaceDataSchema.parse
			);
			if (
				current.contextId !== source.contextId ||
				current.assessment.id !== source.assessment.id ||
				current.participants.length !== ids.length ||
				current.participants.some((person, index) => person.id !== ids[index])
			)
				throw new Error('Unexpected participants');
			latest = current;
			choices = {};
			message = '';
			await tick();
			reviewHeading?.focus();
		} catch (cause) {
			message =
				cause instanceof TeachingRequestError
					? cause.message + ' Votre brouillon est conservé.'
					: 'La version actuelle du passage est indisponible. Votre brouillon est conservé.';
			await focusError();
		} finally {
			pending = false;
		}
	};
	const rebase = async () => {
		if (!latest || !comparison || comparison.conflicts.some((field) => !choices[field.key])) return;
		const updated = comparison.draft;
		source = latest;
		latest = undefined;
		choices = {};
		conflict = false;
		message = '';
		form.reset({ data: updated });
		await form.validateForm({ update: true, focusOnError: false });
		reviewNotice = 'Version actuelle intégrée. Vérifiez les fiches avant d’enregistrer votre décision.';
	};
	const conflictValue = (value: string, field: string) =>
		field === 'Statut' && Object.hasOwn(assessmentStatusLabels, value)
			? assessmentStatusLabels[value as keyof typeof assessmentStatusLabels]
			: value || 'Champ vide';
</script>

<div class="passage min-w-0" {@attach fitDesktopPassage}>
	<header class="passage-heading flex min-w-0 flex-wrap items-center justify-between gap-2">
		<div class="min-w-0">
			<p class="text-sm text-muted-foreground">
				Passage en cours{order.position ? ` · ${order.position} / ${order.total}` : ''}
			</p>
			<h2 class="panel-title wrap-anywhere">{names}</h2>
		</div>
		<div class="timer-panel min-w-0"><OralTimer {durationMinutes} /></div>
		<Button
			bind:ref={rosterTrigger}
			type="button"
			variant="outline"
			class="change-passage"
			aria-expanded={rosterOpen}
			aria-controls="oral-roster"
			onclick={showRoster}>Changer de passage</Button
		>
	</header>
	<div class="rail">
		<aside id="oral-roster" class={['roster min-w-0', { open: rosterOpen }]} aria-labelledby="oral-roster-heading">
			<h2 bind:this={rosterHeading} id="oral-roster-heading" tabindex="-1" class="mb-3 text-base font-semibold">
				Choisir un autre passage
			</h2>
			{@render chooser()}
			<Button type="button" variant="ghost" class="change-passage mt-2" onclick={showRoster}>Fermer le choix</Button>
		</aside>
	</div>

	<form
		id="oral-passage-form"
		method="POST"
		action={actionPath + '?/savePassage'}
		use:transport.enhance
		novalidate
		onsubmit={transport.handleSubmit(save)}
		aria-busy={pending}
		class="scoring-panel min-w-0"
	>
		{#if message}
			<div
				bind:this={errorArea}
				role="alert"
				tabindex="-1"
				class="mb-4 rounded-control border border-destructive p-3 text-sm"
			>
				<p>{message}</p>
				{#if $allErrors.length}<ul class="mt-2 list-inside list-disc">
						{#each $allErrors as issue (issue.path)}<li class="wrap-anywhere">
								{errorLabel(issue.path)} · {issue.messages[0]}
							</li>{/each}
					</ul>{/if}
			</div>
		{/if}
		{#if conflict}
			<section
				class="mb-4 flex min-w-0 flex-col items-start gap-3 rounded-control bg-muted p-3"
				aria-labelledby="oral-review-title"
			>
				<h3 id="oral-review-title" tabindex="-1" bind:this={reviewHeading} class="font-semibold">
					{latest ? 'Comparer les versions' : 'Actualiser les fiches du passage'}
				</h3>
				{#if comparison && latest}
					{#if source.rubricRevision !== latest.rubricRevision}<p class="text-sm">
							Le barème est passé de la révision {source.rubricRevision} à la révision {latest.rubricRevision}.
						</p>{/if}
					{#if source.contextRevision !== latest.contextRevision}<p class="text-sm">
							Le contexte de la soutenance a changé.
						</p>{/if}
					{#each comparison.conflicts as field (field.key)}
						<fieldset class="w-full min-w-0 border-t pt-3">
							<legend class="text-sm font-medium wrap-anywhere">{field.student} · {field.field}</legend>
							<p class="my-2 text-sm wrap-anywhere whitespace-pre-line">
								Votre saisie · {conflictValue(field.local, field.field)}
							</p>
							<p class="my-2 text-sm wrap-anywhere whitespace-pre-line">
								Version enregistrée · {conflictValue(field.saved, field.field)}
							</p>
							{#if !field.retired}<label class="mr-3 inline-flex min-h-11 items-center gap-2 text-sm"
									><input
										type="radio"
										name={field.key}
										checked={choices[field.key] === 'local'}
										onchange={() => {
											choices[field.key] = 'local';
										}}
									/>Garder ma saisie</label
								>{/if}
							<label class="inline-flex min-h-11 items-center gap-2 text-sm"
								><input
									type="radio"
									name={field.key}
									checked={choices[field.key] === 'saved'}
									onchange={() => {
										choices[field.key] = 'saved';
									}}
								/>{field.retired ? 'Accepter le retrait du critère' : 'Garder la version enregistrée'}</label
							>
						</fieldset>
					{:else}<p class="text-sm">
							Vos modifications et les changements enregistrés peuvent être réunis. Relisez les fiches avec le barème
							actuel.
						</p>{/each}
					<Button
						type="button"
						variant="outline"
						disabled={comparison.conflicts.some((field) => !choices[field.key])}
						onclick={rebase}>Reprendre avec la version actuelle</Button
					>
				{:else}
					<Button type="button" variant="outline" disabled={pending} onclick={refresh}>Actualiser et comparer</Button>
				{/if}
			</section>
		{/if}
		{#if reviewNotice}<p role="status" class="mb-3 text-sm">{reviewNotice}</p>{/if}
		<OralScoring data={source} {form} disabled={locked} />
	</form>
	<section class="summary min-w-0" aria-labelledby="oral-summary-heading">
		<div class="min-w-0">
			<h3 id="oral-summary-heading" class="text-base font-semibold">Bilan du passage</h3>
			<div class="text-sm wrap-anywhere text-muted-foreground" role="status">
				{#if pending}<p>Opération en cours…</p>
				{:else if acknowledged}<p>Passage enregistré.</p>
				{:else if changed.length}
					{#if graded}<p>À valider · {outcomes.graded.join(', ')}</p>{/if}
					{#if outcomes.drafts.length}<p>À reprendre · {outcomes.drafts.join(', ')}</p>{/if}
					{#if outcomes.absent.length}<p>Absence à enregistrer · {outcomes.absent.join(', ')}</p>{/if}
					{#if outcomes.updated.length}<p>Fiche mise à jour, statut conservé · {outcomes.updated.join(', ')}</p>{/if}
				{:else}<p>Aucune modification en attente.</p>{/if}
			</div>
		</div>
		{#if order.slot && !order.slot.postponed}
			<OralPostpone data={source} slotId={order.slot.id} disabled={dirty || locked} ondone={onpostponed} />
		{/if}
		{#if order.next && !acknowledged}
			{#if changed.length}<Button
					type="submit"
					form="oral-passage-form"
					value="next"
					variant="outline"
					disabled={locked}>Enregistrer et passer au suivant</Button
				>
			{:else}<Button type="button" variant="outline" disabled={locked} onclick={onnext}>Passage suivant</Button>{/if}
		{/if}
		{#if acknowledged}
			<Button type="button" onclick={() => acknowledged && finish(acknowledged)}>Revenir au choix des passages</Button>
		{:else}
			<Button type="submit" form="oral-passage-form" disabled={pending || conflict || (!captured && !changed.length)}>
				{#if pending}<Spinner data-icon="inline-start" />{/if}
				{captured && !pending ? 'Réessayer l’enregistrement' : submitLabel}
			</Button>
		{/if}
	</section>
</div>

<AlertDialog.Root bind:open={leaveOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Quitter ce passage ?</AlertDialog.Title>
			<AlertDialog.Description
				>{pending
					? 'Une opération est en cours. Attendez sa fin pour quitter le passage.'
					: captured
						? 'Le résultat de l’enregistrement est inconnu. Vous pouvez rester pour réessayer la même demande.'
						: 'Les saisies non enregistrées de ce passage seront perdues.'}</AlertDialog.Description
			>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Continuer le passage</AlertDialog.Cancel>
			<AlertDialog.Action disabled={pending} onclick={leave}>Quitter le passage</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<style>
	.passage {
		display: grid;
		min-width: 0;
		gap: 1rem;
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas: 'heading' 'rail' 'scoring' 'summary';
		align-items: start;
		padding-bottom: env(safe-area-inset-bottom);
	}
	.passage-heading {
		grid-area: heading;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: center;
		border-block: 1px solid var(--border);
	}
	.passage-heading h2 {
		font: 650 clamp(1.8rem, 3.2vw, 3rem)/1.07 var(--font-ui);
		letter-spacing: -0.034em;
		margin: 0.2rem 0 0.4rem;
	}
	.passage-heading :global(.change-passage) {
		justify-self: start;
	}
	.timer-panel {
		padding-top: 0.75rem;
		border-top: 1px solid var(--border);
	}
	.rail {
		grid-area: rail;
		min-width: 0;
		display: none;
	}
	.rail:has(.open) {
		display: block;
	}
	.roster {
		border-block: 1px solid var(--border);
	}
	.scoring-panel {
		grid-area: scoring;
	}
	.summary {
		grid-area: summary;
		border-top: 1px solid var(--border);
		padding: 1rem;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 1rem;
	}
	.summary h3 {
		font: 620 clamp(1.15rem, 2vw, 1.55rem)/1.2 var(--font-ui);
		margin-bottom: 0.4rem;
	}
	.summary :global(button) {
		min-height: 44px;
		min-width: 0;
		height: auto;
		white-space: normal;
	}
	@container assessment-live (min-width: 44rem) {
		.passage-heading {
			grid-template-columns: minmax(0, 1fr) minmax(15rem, 0.86fr) auto;
			gap: clamp(1.2rem, 3vw, 3rem);
		}
		.timer-panel {
			padding: 0;
			border-top: 0;
		}
	}
	@container assessment-live (min-width: 53rem) {
		.passage {
			grid-template-columns: minmax(0, 2.4fr) minmax(15rem, 0.8fr);
			grid-template-areas: 'heading heading' 'scoring summary';
			gap: 1.2rem clamp(1.5rem, 4vw, 4rem);
		}
		.passage:has(.roster.open) {
			grid-template-areas: 'heading heading' 'scoring rail' 'scoring summary';
			grid-template-rows: auto minmax(0, 1fr) auto;
		}
		.rail {
			min-height: 0;
			max-height: 100%;
			overflow: auto;
			overscroll-behavior: contain;
		}
		.summary {
			position: sticky;
			top: 5rem;
		}
	}
	@media (min-width: 80rem) and (min-height: 40rem) and (pointer: fine) {
		.passage {
			height: var(--oral-passage-height, calc(100dvh - 15rem));
			min-height: 24rem;
			grid-template-rows: auto minmax(0, 1fr);
		}
		.scoring-panel,
		.summary {
			max-height: 100%;
			min-height: 0;
			overflow: auto;
			overscroll-behavior: contain;
			scrollbar-width: thin;
		}
		.scoring-panel {
			align-self: stretch;
		}
		.summary {
			position: static;
		}
	}
	.passage-heading {
		padding: 1rem clamp(1rem, 2vw, 1.9rem);
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
	}
	.scoring-panel {
		padding: 0.85rem clamp(0.8rem, 2vw, 1.5rem);
		border: 1px solid var(--border);
		background: var(--card);
		border-radius: var(--radius-lg);
	}
	.summary {
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		background: var(--muted);
	}
	.roster {
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 1rem;
	}
</style>
