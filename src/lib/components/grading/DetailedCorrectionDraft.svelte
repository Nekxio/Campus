<script lang="ts">
	import { assessmentFeedback } from '#lib/grading/assessment-feedback.js';
	import CopyButton from '#lib/components/shared/CopyButton.svelte';
	import PrivacyNotice from '#lib/components/legal/PrivacyNotice.svelte';
	import { onMount, tick, untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import StudentGradeExport from './StudentGradeExport.svelte';
	import CorrectionCalculationDetails from './CorrectionCalculationDetails.svelte';
	import { gradingSelectionQuery } from '#lib/domain/grading-selection.js';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { defaults, superForm, setError, type FormPathLeavesWithErrors } from 'sveltekit-superforms';
	import { zod as zod4, zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import {
		assessmentStatusLabels,
		correctionWriteSchema,
		semesterCommentWriteSchema,
		type CorrectionWrite
	} from '#lib/domain/grading.js';
	import { gradePolicyLabel } from '#lib/domain/grade-policy.js';
	import { calculateStudent } from '#lib/domain/grade-calculation.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { studentGradingResponse, commentReceiptSchema } from '#lib/teaching/action-responses.js';
	import { formatLessonDate } from '#lib/teaching/calendar.js';
	import {
		correctionInput,
		correctionPayload,
		makeCorrectionSchema,
		mergeSavedAssessment,
		previewCorrection,
		submissionMetadata,
		type CorrectionDraft
	} from '#lib/grading/correction-form.js';
	import { hasScoreInputError, scoreDraftSummary } from '#lib/grading/score-draft.js';
	import CorrectionField from './CorrectionField.svelte';
	import CorrectionIndex from './CorrectionIndex.svelte';
	import CorrectionCriteria from './CorrectionCriteria.svelte';
	import { summarizeCorrection } from '#lib/grading/correction-summary.js';
	import type { DetailedCorrectionData } from './DetailedCorrection.svelte';
	let { data, onreload }: { data: DetailedCorrectionData; onreload: () => Promise<void> } = $props();
	// Copy the rubric and initial selection once so a data refresh cannot replace a draft.
	const initial = untrack(() => ({
		rubric: data.rubric,
		student: data.student,
		contextId: data.contextId,
		requestedAssessmentId: data.requestedAssessmentId
	}));
	const rubric = initial.rubric;
	const context = rubric.contexts.find((item) => item.id === initial.contextId);
	let savedStudent = $state.raw(initial.student);
	let savedDates = submissionMetadata(initial.student);
	let selectedIndex = $state(
		Math.max(
			0,
			rubric.assessments.findIndex(({ id }) => id === initial.requestedAssessmentId)
		)
	);
	let groupSelections = $state<Record<string, string>>({});
	const schema = makeCorrectionSchema(
		rubric,
		() => selectedIndex,
		() => savedDates,
		initial.contextId
	);
	const form = superForm<CorrectionDraft, string>(defaults(correctionInput(rubric, initial.student), zod4(schema)), {
		id: 'assessment-correction',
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
	const actionTransport = createFormActionTransport(form);
	const { form: draft, errors, allErrors } = form;
	const commentForm = superForm(
		defaults(
			{
				expectedRevision: initial.student.comment.revision,
				content: initial.student.comment.content
			},
			zod4(semesterCommentWriteSchema)
		),
		{
			id: 'semester-comment',
			dataType: 'json',
			validators: zod4Client(semesterCommentWriteSchema),
			applyAction: 'never',
			invalidateAll: false,
			resetForm: false,
			taintedMessage: false,
			validationMethod: 'submit-only',
			scrollToError: 'off',
			autoFocusOnError: false
		}
	);
	const commentTransport = createFormActionTransport(commentForm);
	const correctionPath = resolve('/enseignant/notation/[contextId]/[studentId]', {
		contextId: initial.contextId,
		studentId: initial.student.id
	});
	const { form: commentDraft, errors: commentErrors } = commentForm;
	let baselines = $state(untrack(() => $draft.assessments.map((item) => JSON.stringify(item))));
	let commentBaseline = $state(untrack(() => $commentDraft.content));
	let pending = $state(false);
	let savingComment = $state(false);
	let backgroundSaving = $state(false);
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	let retryAssessment = $state.raw<{
		requestId: string;
		assessmentId: string;
		correction: CorrectionWrite;
		input: string;
	}>();
	let retryComment = $state.raw<{ requestId: string; expectedRevision: number; content: string }>();
	let autoBlocked = $state(false);
	const inputLocked = $derived(pending && !backgroundSaving);
	let commentOpen = $state(false);
	let submissionOpen = $state(false);
	let historyOpen = $state(false);
	let detailsOpen = $state(false);
	let message = $state('');
	let commentSaved = $state(false);
	let errorMessage = $state('');
	let conflict = $state(false);
	let errorSummary = $state<HTMLDivElement | null>(null);
	let confirmOpen = $state(false);
	let confirmKind = $state<'leave' | 'reload'>('leave');
	let destination = $state<ResolvedPathname>(resolve('/enseignant/notation'));
	let allowNavigation = false;
	const assessment = $derived(rubric.assessments[selectedIndex]);
	// Superforms proxies may mutate nested records without replacing their identity.
	// A fresh snapshot makes status, points and their dependent UI update together.
	const current = $derived.by(() => {
		const value = $draft.assessments[selectedIndex];
		return { ...value, scores: value.scores.map((score) => ({ ...score })) };
	});
	const invalidScoreIds = $derived(
		rubric.assessments
			.filter((item, index) => hasScoreInputError(item, $draft.assessments[index]))
			.map((item) => item.id)
	);
	const selectedScoreInvalid = $derived(invalidScoreIds.includes(assessment.id));
	const selectedInvalid = $derived(!schema.safeParse($draft).success);
	const selectedDirty = $derived(JSON.stringify(current) !== baselines[selectedIndex]);
	const reviewRequired = $derived(
		savedStudent.corrections.find((record) => record.assessmentId === assessment.id)?.needsReview ?? false
	);
	const dirtyCount = $derived(
		$draft.assessments.filter((item, index) => JSON.stringify(item) !== baselines[index]).length
	);
	const commentDirty = $derived($commentDraft.content !== commentBaseline);
	// A lost receipt may have committed even if the draft has since returned to its baseline.
	const dirty = $derived(dirtyCount > 0 || commentDirty || !!retryAssessment || !!retryComment);
	const activeGroup = $derived(groupSelections[assessment.id] ?? assessment.groups[0].id);
	const deadline = $derived(context?.deadlines.find((item) => item.assessmentId === assessment.id));
	const feedback = $derived(
		!selectedDirty && !pending && !retryAssessment && !conflict && !selectedInvalid
			? assessmentFeedback(
					assessment,
					savedStudent.corrections.find((c) => c.assessmentId === assessment.id),
					deadline?.dueAt,
					context?.latenessPolicy
				)
			: null
	);
	const sequence = $derived.by(() => {
		if (data.queueMode === 'blocages') return data.blockingQueue;
		return data.roster.map((member) => ({ studentId: member.id, assessmentId: assessment.id }));
	});

	const studentNames = $derived(new Map(data.roster.map((member) => [member.id, member.name])));
	const indexEntries = $derived(
		sequence.map((entry, index) => ({
			key: entry.studentId + entry.assessmentId,
			label: studentNames.get(entry.studentId) ?? initial.student.name,
			detail:
				data.queueMode === 'blocages'
					? rubric.assessments.find((item) => item.id === entry.assessmentId)?.title
					: undefined,
			href: studentLink(index)
		}))
	);
	const position = $derived(
		sequence.findIndex((item) => item.studentId === initial.student.id && item.assessmentId === assessment.id)
	);
	const navigationQuery = gradingSelectionQuery({
		academicYear: context?.academicYear,
		classId: context?.classId,
		moduleId: rubric.module.id,
		contextId: initial.contextId,
		studentId: initial.student.id
	});
	const gridLink = $derived(
		resolve('/enseignant/notation') +
			`?${navigationQuery}` +
			(data.queueMode === 'blocages'
				? '&vue=blocages'
				: data.queueMode === 'evaluations'
					? '&vue=evaluations&evaluation=' + assessment.id
					: '')
	);
	const rubricQuery = `retour=notation&${navigationQuery}`;

	const preview = $derived({
		...savedStudent,
		corrections: $draft.assessments.map((item) =>
			previewCorrection(
				item,
				rubric.module.revision,
				savedStudent.corrections.find((record) => record.assessmentId === item.assessmentId),
				savedDates[item.assessmentId]
			)
		)
	});
	const submittedAt = $derived(preview.corrections.find((item) => item.assessmentId === assessment.id)?.submittedAt);
	const calculated = $derived(
		calculateStudent(rubric.assessments, rubric.results, preview, context?.deadlines, context?.latenessPolicy)
	);
	const summary = $derived(summarizeCorrection(rubric, $draft, calculated, invalidScoreIds));
	const statusOptions = Object.entries(assessmentStatusLabels).map(([value, label]) => ({
		value,
		label
	}));
	const delayOptions = [
		{ value: 'automatic', label: 'Pénalité automatique' },
		{ value: 'exempt', label: 'Exception accordée' },
		{ value: 'refused', label: 'Projet explicitement non remis / refusé' }
	];
	const groupTotal = (groupId: string) => scoreDraftSummary(assessment, current, groupId);

	function changeAssessment(index: number) {
		selectedIndex = index;
		form.errors.set({});
		if (!conflict) errorMessage = '';
		message = '';
	}
	async function focusError() {
		await tick();
		errorSummary?.focus();
	}
	function applyErrors(fields: Record<string, string>, index: number) {
		const snapshot = form.capture();
		for (const [raw, text] of Object.entries(fields)) {
			const path = raw.replace(/\.(\d+)(?=\.|$)/g, '[$1]');
			const scoped = /^(scores|status|submissionUrl|submittedAt|latenessDecision)(\.|\[|$)/.test(path)
				? `assessments[${index}].${path}`
				: '';
			setError(snapshot, scoped as FormPathLeavesWithErrors<CorrectionDraft> | '', text, {
				overwrite: true
			});
		}
		errors.set(snapshot.errors);
	}
	async function save(event?: SubmitEvent, requestedIndex = selectedIndex) {
		event?.preventDefault();
		if (pending || conflict) return;
		pending = true;
		savingComment = false;
		errorMessage = '';
		message = '';
		const index = retryAssessment
			? rubric.assessments.findIndex((entry) => entry.id === retryAssessment?.assessmentId)
			: requestedIndex;
		backgroundSaving = !event;
		try {
			if (!retryAssessment) {
				const validated = event
					? await form.validateForm({ update: true, focusOnError: false })
					: { valid: validAt(index), data: $draft };
				if (!validated.valid) {
					errorMessage = 'Vérifiez les champs indiqués. Toutes vos saisies sont conservées.';
					await focusError();
					return;
				}
				const input = validated.data.assessments[index];
				const payload = correctionWriteSchema.parse(
					correctionPayload(
						input,
						rubric.module.revision,
						savedStudent.corrections.find((record) => record.assessmentId === input.assessmentId),
						savedDates[input.assessmentId]
					)
				);
				retryAssessment = {
					requestId: crypto.randomUUID(),
					assessmentId: input.assessmentId,
					correction: payload,
					input: JSON.stringify(input)
				};
			}
			const command = retryAssessment;
			const saved = await actionTransport.submit(
				correctionPath + '?/saveAssessment',
				{ assessmentId: command.assessmentId, correction: command.correction, requestId: command.requestId },
				studentGradingResponse(initial.student.id, command.assessmentId)
			);
			retryAssessment = undefined;
			autoBlocked = false;
			savedStudent = mergeSavedAssessment(savedStudent, saved, command.assessmentId);
			if (!commentDirty) {
				commentForm.reset({
					data: { expectedRevision: saved.comment.revision, content: saved.comment.content }
				});
				commentBaseline = saved.comment.content;
				savedStudent = { ...savedStudent, comment: saved.comment };
			}
			savedDates = submissionMetadata(savedStudent);
			const fresh = correctionInput(rubric, savedStudent).assessments[index];
			draft.update((value) => ({
				assessments: value.assessments.map((item, itemIndex) =>
					itemIndex === index && JSON.stringify(item) === command.input ? fresh : item
				)
			}));
			baselines[index] = JSON.stringify(fresh);
			form.errors.set({});
			if (event) message = `${rubric.assessments[index].title} enregistré.`;
		} catch (error) {
			autoBlocked = true;
			if (error instanceof TeachingRequestError) {
				if (error.decodedServerError && error.status >= 400 && error.status < 500) retryAssessment = undefined;
				conflict = error.status === 409;
				applyErrors(
					Object.fromEntries(
						Object.entries(error.fields).map(([path, text]) => [path.replace(/^correction\./, ''), text])
					),
					index
				);
				errorMessage = conflict
					? 'La correction ou le barème a changé depuis son ouverture. Vos saisies sont conservées. Rechargez la version actuelle avant de reprendre.'
					: error.message;
			} else errorMessage = 'Enregistrement impossible. Vos saisies sont conservées ; réessayez.';
			if (event || conflict) await focusError();
		} finally {
			pending = false;
			backgroundSaving = false;
		}
	}
	async function saveComment(event?: SubmitEvent) {
		event?.preventDefault();

		if (pending || conflict) return;
		pending = true;
		savingComment = true;
		commentSaved = false;
		backgroundSaving = !event;
		errorMessage = '';
		message = '';
		try {
			if (!retryComment) {
				const validated = await commentForm.validateForm({ update: true, focusOnError: false });
				if (!validated.valid) {
					errorMessage = 'Vérifiez le commentaire. Votre texte est conservé.';
					await focusError();
					return;
				}
				retryComment = { ...validated.data, requestId: crypto.randomUUID() };
			}
			const command = retryComment;
			const saved = await commentTransport.submit(
				correctionPath + '?/saveComment',
				command,
				commentReceiptSchema.parse
			);
			retryComment = undefined;
			autoBlocked = false;
			commentDraft.update((value) => ({
				expectedRevision: saved.revision,
				content: value.content === command.content ? saved.content : value.content
			}));
			commentBaseline = saved.content;
			savedStudent = { ...savedStudent, comment: saved };
			commentSaved = true;
		} catch (error) {
			autoBlocked = true;
			if (error instanceof TeachingRequestError) {
				if (error.decodedServerError && error.status >= 400 && error.status < 500) retryComment = undefined;
				conflict = error.status === 409;
				commentErrors.set(error.fields.content ? { content: [error.fields.content] } : {});
				errorMessage = conflict
					? 'Le commentaire a changé depuis son ouverture. Votre texte est conservé. Rechargez la version actuelle avant de reprendre.'
					: error.message;
			} else errorMessage = 'Enregistrement du commentaire impossible. Votre texte est conservé ; réessayez.';
			if (event || conflict) await focusError();
		} finally {
			pending = false;
			backgroundSaving = false;
			savingComment = false;
		}
	}
	const schemasByAssessment = rubric.assessments.map((_, index) =>
		makeCorrectionSchema(
			rubric,
			() => index,
			() => savedDates,
			initial.contextId
		)
	);
	const validAt = (index: number) => schemasByAssessment[index].safeParse($draft).success;
	$effect(() => {
		const comment = $commentDraft.content;
		if (pending || conflict || autoBlocked || confirmOpen) return;
		const target = retryAssessment
			? rubric.assessments.findIndex((entry) => entry.id === retryAssessment?.assessmentId)
			: $draft.assessments.findIndex(
					(entry, index) =>
						JSON.stringify(entry) !== baselines[index] &&
						!savedStudent.corrections.find((record) => record.assessmentId === entry.assessmentId)?.needsReview &&
						validAt(index)
				);
		if (target < 0 && !commentDirty && !retryComment) return;
		const timer = setTimeout(() => {
			if (target >= 0) void save(undefined, target);
			else if (comment === $commentDraft.content) void saveComment();
		}, 900);
		return () => clearTimeout(timer);
	});
	beforeNavigate((navigation) => {
		if (allowNavigation || (!dirty && !pending)) return;
		navigation.cancel();
		if (navigation.willUnload || !navigation.to) return;
		destination = (navigation.to.url.pathname + navigation.to.url.search + navigation.to.url.hash) as ResolvedPathname;
		confirmKind = 'leave';
		confirmOpen = true;
	});
	async function confirmDiscard() {
		if (pending) return;
		confirmOpen = false;
		if (confirmKind === 'reload') {
			pending = true;
			try {
				await onreload();
			} catch {
				errorMessage = 'Actualisation impossible. Vos saisies sont conservées ; réessayez.';
				await focusError();
			} finally {
				pending = false;
			}
			return;
		}
		allowNavigation = true;
		try {
			await goto(destination);
		} catch {
			errorMessage = 'Impossible d’ouvrir cette page. Vos saisies sont conservées.';
			await focusError();
		} finally {
			allowNavigation = false;
		}
	}
	function studentLink(index: number) {
		return (
			resolve('/enseignant/notation/[contextId]/[studentId]', {
				contextId: initial.contextId,
				studentId: sequence[index].studentId
			}) + `?evaluation=${sequence[index].assessmentId}&file=${data.queueMode ?? 'etudiants'}`
		);
	}
	async function revealPanel(id: string) {
		await tick();
		document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
	}
	const toggleCalculationDetails = async () => {
		detailsOpen = !detailsOpen;
		if (!detailsOpen) return;
		await tick();
		const panel = document.getElementById('calculation-details');
		panel?.focus({ preventScroll: true });
		panel?.scrollIntoView({ block: 'nearest' });
	};
	function toggleSubmission() {
		submissionOpen = !submissionOpen;
		if (submissionOpen) void revealPanel('submission-fields');
	}
	const focusSubmissionLink = async () => {
		submissionOpen = true;
		await tick();
		jumpTo('submission-url', 'center');
	};
	function toggleComment() {
		commentOpen = !commentOpen;
		if (commentOpen) void revealPanel('semester-comment');
	}
	function toggleHistory() {
		historyOpen = !historyOpen;
		if (historyOpen) void revealPanel('retired-score-history');
	}
	const jumpTo = (id: string, block: ScrollLogicalPosition = 'start') => {
		const target = document.getElementById(id);
		// Instant scrolling also avoids animated travel with the software keyboard open.
		target?.scrollIntoView({ block, behavior: 'instant' });
		target?.focus({ preventScroll: true });
	};
	function reserveDesktopViewport(node: HTMLDivElement) {
		function measure() {
			const documentTop = node.getBoundingClientRect().top + window.scrollY;
			node.style.setProperty('--correction-height', `${Math.max(0, window.innerHeight - documentTop - 8)}px`);
		}
		measure();
		window.addEventListener('resize', measure);
		return () => window.removeEventListener('resize', measure);
	}
</script>

<svelte:window
	ononline={() => {
		autoBlocked = false;
	}}
/>

<div class="grading-frame">
	<div class="correction flex min-w-0 flex-col gap-4" data-bounded={true} {@attach reserveDesktopViewport}>
		<div class="correction-links flex flex-wrap items-center justify-between gap-1">
			<Button href={gridLink} variant="ghost" class="min-h-11" disabled={pending}
				><ChevronLeftIcon data-icon="inline-start" />Retour à la grille</Button
			>
			<Button
				href={`${resolve('/enseignant/modules/[moduleId]/bareme', { moduleId: rubric.module.id })}?${rubricQuery}`}
				variant="ghost"
				class="min-h-11"
				disabled={pending}>Voir le barème</Button
			>
		</div>

		<div class="correction-master">
			<CorrectionIndex
				id="correction-choice"
				title={data.queueMode === 'blocages' ? 'Blocages à traiter' : 'Étudiants'}
				navigationLabel="Index des corrections"
				choiceLabel="Choisir une correction"
				entries={indexEntries}
				current={position}
				disabled={pending}
			/>
		</div>
		<section class="context-strip flex min-w-0 flex-col gap-3" aria-label="Contexte de la correction">
			<div class="context-identity">
				<div class="min-w-0">
					<h1 class="correction-title">
						{initial.student.name}
					</h1>
					<p class="text-sm wrap-anywhere text-muted-foreground">
						{context?.className} · {context?.academicYear} · {rubric.module.title}
					</p>
				</div>
				<Field.Field class="gap-1"
					><Field.FieldLabel for="assessment-choice">Évaluation</Field.FieldLabel><NativeSelect.Root
						id="assessment-choice"
						disabled={!ready || pending || !!retryAssessment}
						value={String(selectedIndex)}
						class="w-full"
						onchange={(event) => changeAssessment(Number(event.currentTarget.value))}
						>{#each rubric.assessments as item, index (item.id)}<NativeSelect.Option value={String(index)}
								>{item.title}</NativeSelect.Option
							>{/each}</NativeSelect.Root
					>
					{#if assessment.title.length > 28}<Field.FieldDescription class="text-xs wrap-anywhere"
							>{assessment.title}</Field.FieldDescription
						>{/if}
				</Field.Field>
				<CorrectionField
					{form}
					id="assessment-status"
					formId="correction-form"
					disabled={inputLocked}
					name={`assessments[${selectedIndex}].status`}
					label="Statut de l’évaluation"
					options={statusOptions}
				/>
				<nav class="flex flex-wrap items-center justify-end gap-1" aria-label="Étudiants">
					<Button
						type="button"
						variant="outline"
						class="correction-jump min-h-11"
						aria-label="Aller aux points"
						aria-controls="correction-entry"
						disabled={!ready}
						onclick={() => {
							const input = Array.from(
								document.querySelectorAll<HTMLInputElement>(
									'#correction-form input[inputmode="numeric"]:not(:disabled)'
								)
							).find((field) => field.getClientRects().length);
							if (input) {
								input.scrollIntoView({ block: 'center', behavior: 'instant' });
								input.focus({ preventScroll: true });
							} else jumpTo('correction-entry');
						}}>Points</Button
					>
					<Button
						type="button"
						variant="outline"
						class="correction-jump mr-auto min-h-11"
						aria-controls="correction-summary"
						disabled={!ready}
						onclick={() => jumpTo('correction-summary')}>Bilan</Button
					>
					<span class="mr-1 text-sm text-muted-foreground tabular-nums"
						>{data.queueMode === 'blocages' ? 'Blocage ' : ''}{position + 1} / {sequence.length}</span
					><Button
						href={position > 0 ? studentLink(position - 1) : undefined}
						disabled={pending || position <= 0}
						variant="ghost"
						size="icon"
						class="min-h-11 min-w-11"
						aria-label={data.queueMode === 'blocages' ? 'Blocage précédent' : 'Étudiant précédent'}
						><ChevronLeftIcon /></Button
					><Button
						href={position < sequence.length - 1 ? studentLink(position + 1) : undefined}
						disabled={pending || position >= sequence.length - 1}
						variant="ghost"
						size="icon"
						class="min-h-11 min-w-11"
						aria-label={data.queueMode === 'blocages' ? 'Blocage suivant' : 'Étudiant suivant'}
						><ChevronRightIcon /></Button
					>
				</nav>
			</div>
		</section>
		<aside class="context-facts" aria-labelledby="student-submission-heading">
			<h2 id="student-submission-heading">Remise et suivi</h2>
			{#if savedStudent.corrections.find((record) => record.assessmentId === assessment.id)?.submissionUrl}<Button
					href={savedStudent.corrections.find((record) => record.assessmentId === assessment.id)!.submissionUrl!}
					target="_blank"
					rel="noopener noreferrer"
					variant="outline"
					class="min-h-11">Ouvrir la remise<ExternalLinkIcon data-icon="inline-end" /></Button
				>{/if}
			<div class="submission-dates text-xs">
				<p>
					{current.submittedAt
						? submittedAt
							? `Remise : ${formatLessonDate(submittedAt)}`
							: 'Date de remise à vérifier'
						: 'Date de remise non renseignée'}
				</p>
				<p class="text-muted-foreground">
					{deadline ? `Échéance : ${formatLessonDate(deadline.dueAt)}` : 'Aucune échéance commune'}
				</p>
			</div>
			{#if assessment.kind === 'project'}<p class="text-xs text-muted-foreground">
					{summary.assessments[selectedIndex].delay}
				</p>{/if}
			<Button
				type="button"
				variant="ghost"
				class="min-h-11"
				aria-expanded={submissionOpen}
				aria-controls="submission-fields"
				disabled={!ready || pending}
				onclick={toggleSubmission}>Modifier la remise</Button
			>
			<Button
				type="button"
				variant="ghost"
				class="min-h-11"
				aria-label="Commentaire privé du semestre"
				aria-expanded={commentOpen}
				aria-controls="semester-comment"
				disabled={!ready || pending}
				onclick={toggleComment}>Commentaire privé<ChevronRightIcon data-icon="inline-end" /></Button
			>
		</aside>
		<div class="correction-body flex min-w-0 flex-col gap-4">
			{#if errorMessage || $allErrors.length}
				<Alert.Root
					variant="destructive"
					bind:ref={errorSummary}
					role={$allErrors.length ? 'group' : 'alert'}
					aria-labelledby="correction-feedback-title"
					tabindex={-1}
					class="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				>
					<CircleAlertIcon aria-hidden="true" />
					<Alert.Title id="correction-feedback-title"
						>{conflict ? 'Version à actualiser' : 'Vérifiez la correction'}</Alert.Title
					>
					<Alert.Description
						><div class="flex flex-col gap-2">
							<p>{errorMessage}</p>
							{#if $allErrors.length}<ul class="flex flex-col gap-1">
									{#each $allErrors as error (error.path)}<li>
											{#if error.path === `assessments[${selectedIndex}].submissionUrl`}
												<Button
													type="button"
													variant="link"
													class="h-auto min-h-11 max-w-full justify-start px-0 text-left whitespace-normal"
													onclick={focusSubmissionLink}>Lien de la remise · {error.messages[0]}</Button
												>
											{:else}{error.messages[0]}{/if}
										</li>{/each}
								</ul>{/if}
							{#if conflict}<Button
									type="button"
									variant="outline"
									class="min-h-11 self-start"
									disabled={pending}
									onclick={() => {
										confirmKind = 'reload';
										confirmOpen = true;
									}}>Recharger la version actuelle</Button
								>{/if}
						</div></Alert.Description
					>
				</Alert.Root>
			{/if}
			<form
				method="POST"
				id="correction-form"
				action={correctionPath + '?/saveAssessment'}
				use:actionTransport.enhance
				novalidate
				onsubmit={actionTransport.handleSubmit(save)}
				aria-busy={pending && !savingComment}
				class="flex min-w-0 flex-col gap-4"
			>
				<fieldset disabled={inputLocked} class="correction-fields min-w-0" data-submission={submissionOpen}>
					<CorrectionCriteria
						{form}
						{assessment}
						assessmentIndex={selectedIndex}
						{current}
						pending={inputLocked}
						{activeGroup}
						onGroupChange={(value) => (groupSelections[assessment.id] = value)}
					/>
					{#if submissionOpen}<Field.FieldGroup id="submission-fields" class="submission-fields gap-4 border-t pt-4">
							<CorrectionField
								{form}
								name={`assessments[${selectedIndex}].submissionUrl`}
								id="submission-url"
								label="Lien de la remise"
								required={false}
								type="url"
								description="Lien HTTPS vers GitHub, Teams ou le support reçu."
							/>
							<CorrectionField
								{form}
								name={`assessments[${selectedIndex}].submittedAt`}
								id="submission-date"
								label="Date de remise"
								required={current.status === 'graded' &&
									assessment.kind === 'project' &&
									current.latenessDecision === 'automatic' &&
									!!deadline}
								type="datetime-local"
							/>
							{#if assessment.kind === 'project'}<CorrectionField
									{form}
									name={`assessments[${selectedIndex}].latenessDecision`}
									id="submission-delay"
									label="Décision de retard ou non-remise"
									options={delayOptions}
									description={gradePolicyLabel(context?.latenessPolicy)}
								/>{/if}
							{#if deadline?.submissionInstructions}<p
									class="text-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground"
								>
									{deadline.submissionInstructions}
								</p>{/if}
						</Field.FieldGroup>{/if}
				</fieldset>
			</form>

			{#if commentOpen}<section
					id="semester-comment"
					class="flex flex-col gap-3 border-t pt-4"
					aria-label="Commentaire privé du semestre"
				>
					<form
						method="POST"
						id="semester-comment-form"
						action={correctionPath + '?/saveComment'}
						use:commentTransport.enhance
						novalidate
						onsubmit={commentTransport.handleSubmit(saveComment)}
						aria-busy={savingComment}
					>
						<Field.FieldGroup>
							<CorrectionField
								form={commentForm}
								name="content"
								id="semester-comment-content"
								label="Commentaire privé du semestre"
								required={false}
								multiline
								maxlength={10000}
								disabled={pending}
								description="Conservé pour cet étudiant et ce module, prêt à copier dans le formulaire de l’école."
							/>
							<div class="flex flex-wrap items-center gap-3">
								<Button
									type="submit"
									variant="outline"
									class="min-h-11"
									disabled={pending || conflict || (!commentDirty && !retryComment)}
									>{#if savingComment}<Spinner data-icon="inline-start" />{/if}Enregistrer le commentaire</Button
								><CopyButton
									value={$commentDraft.content}
									disabled={!$commentDraft.content}
									variant="ghost"
									failure="Copie indisponible. Sélectionnez le commentaire pour le copier."
								/><span class="text-sm text-muted-foreground" role="status"
									>{savingComment
										? 'Enregistrement du commentaire…'
										: commentDirty || retryComment
											? 'Commentaire non enregistré'
											: commentSaved
												? 'Commentaire privé enregistré.'
												: ''}</span
								>
							</div>
						</Field.FieldGroup>
					</form>
				</section>{/if}
			{#if historyOpen && savedStudent.retiredScores.length}<section
					id="retired-score-history"
					class="flex flex-col gap-3 border-t pt-3"
					aria-label="Points conservés de critères retirés"
				>
					<h3 class="text-sm font-medium">Points conservés de critères retirés</h3>
					<ul class="flex flex-col gap-2 text-sm text-muted-foreground">
						{#each savedStudent.retiredScores as score, index (`${score.assessmentTitle}:${score.label}:${index}`)}<li
								class="wrap-anywhere"
							>
								{score.assessmentTitle} · {score.label} : {score.points ?? 'N/D'} / {score.maxPoints}
							</li>{/each}
					</ul>
				</section>{/if}
			<section
				id="calculation-details"
				tabindex="-1"
				hidden={!detailsOpen}
				aria-label="Détails du bilan"
				class="calculation-details correction-jump-target flex flex-col gap-4 border-t pt-4"
			>
				<h2 class="item-title">Détails du bilan</h2>
				{#if reviewRequired}<Alert.Root
						><CircleAlertIcon aria-hidden="true" /><Alert.Title>Barème modifié · correction à revoir</Alert.Title
						><Alert.Description
							>Vos points sont conservés. Vérifiez-les puis enregistrez cette évaluation pour confirmer la nouvelle
							grille.</Alert.Description
						></Alert.Root
					>{/if}
				<StudentGradeExport {rubric} contextId={initial.contextId} student={savedStudent} disabled={dirty || pending} />
				{#key assessment.id}
					<details class="min-w-0 border-y">
						<summary class="min-h-11 cursor-pointer py-3 text-sm font-medium"
							>Retour individuel · {assessment.title}</summary
						>
						{#if feedback}
							<p class="text-sm text-muted-foreground">
								Relisez le retour pour {savedStudent.name}. Le commentaire privé et le lien de remise sont exclus.
							</p>
							<p class="my-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap select-text" data-feedback>
								{feedback}
							</p>
							<div class="mb-3 flex flex-wrap items-center gap-2">
								<CopyButton
									value={feedback}
									variant="outline"
									label="Copier le retour"
									failure="Sélectionnez le retour ci-dessus pour le copier."
								/>
								<a
									class="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
									href={`data:text/plain;charset=utf-8,${encodeURIComponent(feedback)}`}
									download={`Retour - ${savedStudent.name} - ${assessment.title}.txt`}>Télécharger le texte</a
								>
							</div>
						{:else}
							<p class="pb-3 text-sm text-muted-foreground">
								Le retour est disponible après enregistrement d’une évaluation complète et vérifiée.
							</p>
						{/if}
					</details>
				{/key}
				<p class="text-xs text-muted-foreground">
					{assessment.groups.map((group) => `${group.title} ${groupTotal(group.id)}`).join(' + ')}
				</p>
				<CorrectionCalculationDetails assessments={summary.assessments} results={summary.results} />
				{#if summary.diagnostics.length}<section
						id="correction-diagnostics"
						class="flex flex-col gap-4 border-t pt-4"
						aria-label="Détails de la correction"
					>
						<h3 class="item-title">Détails de la correction</h3>
						{#each summary.diagnostics as group (group.id)}<div class="flex flex-col gap-2">
								<h4 class="text-sm font-medium wrap-anywhere">{group.title}</h4>
								<ul class="flex flex-col gap-1 text-sm text-muted-foreground">
									{#each group.issues as issue, index (`${group.id}:${index}`)}<li class="wrap-anywhere">
											{issue}
										</li>{/each}
								</ul>
							</div>{/each}
					</section>{/if}
			</section>
			<PrivacyNotice>
				Les notes, absences, liens et dates de remise ainsi que les commentaires sont des données privées utilisées pour
				l’évaluation et le suivi pédagogique.
			</PrivacyNotice>
		</div>
		<section
			id="correction-summary"
			tabindex="-1"
			class="bottom-summary correction-jump-target flex min-w-0 flex-wrap items-center justify-between gap-3"
			aria-label="Bilan des évaluations"
		>
			<div class="min-w-0">
				<h2 class="text-sm font-semibold wrap-anywhere tabular-nums">
					{assessment.title} · {summary.assessments[selectedIndex].mark}
				</h2>
				{#if rubric.results.length === 1}<p class="text-xs wrap-anywhere text-muted-foreground tabular-nums">
						{rubric.results[0].title} · {summary.results[0].mark}
					</p>{/if}
				<Button
					type="button"
					variant="ghost"
					class="min-h-11"
					aria-expanded={detailsOpen}
					aria-controls="calculation-details"
					disabled={!ready}
					onclick={toggleCalculationDetails}
					>{rubric.results.length > 1
						? `Détails du bilan (${rubric.results.length} résultats)`
						: 'Détails du bilan'}</Button
				>
			</div>
			<div class="summary-actions flex flex-wrap items-center gap-2">
				<Button
					type="button"
					variant="outline"
					class="correction-jump min-h-11"
					aria-controls="correction-entry"
					disabled={!ready}
					onclick={() => jumpTo('correction-entry')}>Revenir à la saisie</Button
				>
				<p role="status" aria-live="polite" class="save-state text-sm text-muted-foreground">
					{selectedScoreInvalid
						? 'Corrigez les points signalés avant d’enregistrer. Vos saisies sont conservées.'
						: selectedInvalid
							? 'Corrigez les champs signalés avant d’enregistrer. Vos saisies sont conservées.'
							: reviewRequired
								? 'Barème modifié : vérifiez puis enregistrez cette évaluation.'
								: pending && !savingComment
									? 'Enregistrement de l’évaluation…'
									: dirtyCount || retryAssessment
										? autoBlocked
											? 'Sauvegarde interrompue. Réessayez.'
											: 'Sauvegarde automatique en attente…'
										: savingComment || commentDirty || retryComment
											? commentOpen
												? ''
												: savingComment
													? 'Enregistrement du commentaire…'
													: 'Commentaire non enregistré.'
											: message || 'Aucune modification en attente.'}
				</p>
				{#if savedStudent.retiredScores.length}<Button
						type="button"
						variant="ghost"
						class="min-h-11"
						aria-expanded={historyOpen}
						aria-controls="retired-score-history"
						disabled={!ready}
						onclick={toggleHistory}>Critères retirés ({savedStudent.retiredScores.length})</Button
					>{/if}

				<Button
					type="submit"
					form="correction-form"
					class="min-h-11"
					disabled={pending || conflict || (!selectedDirty && !reviewRequired && !retryAssessment)}
					>{#if pending && !savingComment}<Spinner data-icon="inline-start" />{/if}Enregistrer {assessment.title}</Button
				>
			</div>
		</section>
	</div>
</div>

<AlertDialog.Root bind:open={confirmOpen}
	><AlertDialog.Content class="max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] overflow-y-auto"
		><AlertDialog.Header
			><AlertDialog.Title
				>{confirmKind === 'reload' ? 'Recharger la correction ?' : 'Quitter la correction ?'}</AlertDialog.Title
			><AlertDialog.Description
				>{pending
					? 'Un enregistrement est en cours. Attendez sa fin avant de quitter la correction.'
					: confirmKind === 'reload'
						? 'La version actuelle remplacera toutes les évaluations et le commentaire en cours. Les modifications non enregistrées seront perdues.'
						: 'Les modifications non enregistrées des évaluations et du commentaire seront perdues.'}</AlertDialog.Description
			></AlertDialog.Header
		><AlertDialog.Footer
			><AlertDialog.Cancel class="min-h-11">Continuer à modifier</AlertDialog.Cancel><AlertDialog.Action
				class="min-h-11"
				disabled={pending}
				onclick={confirmDiscard}
				>{confirmKind === 'reload' ? 'Recharger et remplacer' : 'Quitter sans enregistrer'}</AlertDialog.Action
			></AlertDialog.Footer
		></AlertDialog.Content
	></AlertDialog.Root
>

<style>
	.calculation-details[hidden] {
		display: none;
	}
	.correction {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		min-width: 0;
		padding-bottom: max(1rem, env(safe-area-inset-bottom));
	}
	.correction-links {
		border-bottom: 1px solid var(--border);
	}
	.correction-master,
	.context-strip,
	.correction-body,
	.context-facts,
	.bottom-summary {
		min-width: 0;
	}
	.correction-title {
		font-family: var(--font-display);
		line-height: 1.08;
		letter-spacing: -0.034em;
		margin-bottom: 0.3rem;
		overflow-wrap: anywhere;
	}
	.context-identity {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		align-items: end;
		gap: 0.65rem 1rem;
	}
	.context-identity > div:first-child,
	.context-identity nav {
		grid-column: 1/-1;
	}
	.context-identity nav {
		justify-content: start;
		padding: 0;
	}
	.context-facts {
		border-top: 1px solid var(--border);
		padding-top: 0.75rem;
		align-self: start;
	}
	.context-facts h2 {
		font-size: 1rem;
		font-weight: 650;
	}
	.context-facts .submission-dates {
		font-variant-numeric: tabular-nums;
	}
	.context-facts :global(button),
	.context-facts :global(a) {
		max-width: 100%;
		height: auto;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.correction-body {
		padding: 0.85rem 1rem;
		border-radius: var(--radius-lg);
		background: var(--card);
	}
	.bottom-summary {
		padding-block: 0.8rem;
		border-top: 1px solid var(--border);
		align-items: center;
	}
	.bottom-summary h2 {
		font-size: 1.05rem;
	}
	.summary-actions {
		justify-content: flex-end;
	}
	.correction-jump-target {
		scroll-margin-block: 1rem;
	}
	.correction-jump-target:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: -2px;
	}
	.correction :global([data-slot='native-select']) {
		min-height: 2.75rem;
		font-size: 1rem;
	}
	@container assessment-desk (max-width: 41.99rem) {
		.correction {
			gap: 0.7rem;
		}
		.context-facts {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 0.15rem 0.5rem;
		}
		.context-facts h2,
		.context-facts .submission-dates,
		.context-facts > p,
		.context-facts > :global(a) {
			grid-column: 1/-1;
		}
		.summary-actions {
			width: 100%;
			justify-content: start;
		}
		.summary-actions :global(button) {
			flex: 1 1 9rem;
			min-height: 2.75rem;
			white-space: normal;
		}
		.summary-actions .save-state:not(:empty),
		.summary-actions :global(button[type='submit']) {
			flex-basis: 100%;
		}
		.summary-actions .save-state:empty {
			margin: 0;
		}
		.correction-links :global(a) {
			padding-inline: 0.4rem;
		}
	}
	@container assessment-desk (max-width: 28rem) {
		.context-identity {
			grid-template-columns: minmax(0, 1fr);
		}
		.context-facts > :global(button) {
			padding-inline: 0.375rem;
		}
	}
	@container assessment-desk (min-width: 42rem) {
		.correction {
			grid-template-columns: minmax(0, 1fr) minmax(12rem, 0.37fr);
			grid-template-areas: 'links links' 'master master' 'context context' 'body facts' 'summary summary';
			column-gap: clamp(1.25rem, 2.4vw, 3rem);
		}
		.correction-links {
			grid-area: links;
		}
		.correction-master {
			grid-area: master;
		}
		.context-strip {
			grid-area: context;
		}
		.correction-body {
			grid-area: body;
		}
		.context-facts {
			grid-area: facts;
		}
		.bottom-summary {
			grid-area: summary;
		}
		.context-identity {
			grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.8fr) minmax(0, 0.8fr);
			align-items: center;
		}
		.context-identity > div:first-child {
			grid-column: auto;
		}
		.context-facts {
			display: flex;
			align-items: flex-start;
			flex-direction: column;
			gap: 0.5rem;
		}
		.context-facts :global(button) {
			justify-content: start;
			padding-inline: 0.5rem;
		}
		.correction :global(.submission-fields) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@container assessment-desk (min-width: 61rem) {
		.correction {
			grid-template-columns: clamp(10rem, 16%, 16rem) minmax(0, 1fr) clamp(13rem, 18%, 19rem);
			grid-template-areas: 'links links links' 'master context context' 'master body facts' 'master summary summary';
			row-gap: 0.75rem;
		}
		.context-identity {
			grid-template-columns: minmax(0, 1fr) repeat(2, minmax(10rem, 0.58fr)) auto;
		}
		.context-identity nav {
			grid-column: auto;
			max-width: 15rem;
		}
	}
	@media (min-width: 80rem) and (min-height: 36rem) {
		@container assessment-desk (min-width: 61rem) {
			.correction :global(.correction-jump) {
				display: none;
			}
			.correction[data-bounded='true'] {
				padding-bottom: 0;
				position: relative;
				overflow: clip;
				height: var(--correction-height, calc(100dvh - 5rem));
				grid-template-rows: auto auto minmax(10rem, 1fr) auto;
			}
			.correction-master,
			.correction-body,
			.context-facts {
				min-height: 0;
				overflow-y: auto;
				overscroll-behavior: contain;
				scrollbar-width: thin;
			}
			.context-facts {
				max-height: 100%;
			}
			.correction-body {
				position: relative;
			}
			.correction-body > * {
				flex-shrink: 0;
			}
			.correction-body #retired-score-history ul {
				max-height: min(18rem, 45dvh);
				overflow-y: auto;
				overscroll-behavior: contain;
			}
			.correction :global([data-slot='native-select']) {
				font-size: 0.875rem;
			}
			.save-state {
				max-width: 23rem;
			}
		}
	}
	@media (pointer: coarse) {
		.correction :global([data-slot='native-select']),
		.correction :global([data-slot='input']),
		.correction :global([data-slot='textarea']) {
			font-size: 1rem;
		}
	}
	.grading-frame {
		container: assessment-desk / inline-size;
	}
	.correction-title {
		font-size: clamp(1.7rem, 2.8vw, 2.5rem);
		font-weight: 650;
	}
	.context-facts h2 {
		margin-bottom: 0.25rem;
	}
	.bottom-summary .save-state {
		font-size: 0.8125rem;
	}
</style>
