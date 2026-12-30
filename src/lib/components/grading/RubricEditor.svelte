<script lang="ts">
	import ActionNotice from '#lib/components/ActionNotice.svelte';
	import { courseErrorMessage } from '#lib/client/form-feedback.js';
	import { currentAcademicYear } from '#lib/domain/academic-year.js';
	import ModulePageNavigation from '#lib/components/teaching/ModulePageNavigation.svelte';
	import { tick, untrack } from 'svelte';
	import { defaults, setError, superForm, type FormPathLeavesWithErrors } from 'sveltekit-superforms';
	import { zod as zod4, zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import { afterNavigate, beforeNavigate, goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import RubricCriteria from './RubricCriteria.svelte';
	import { sectionWeightLabel } from '#lib/domain/grade-export.js';
	import { rubricUpdateSchema, rubricSaveReviewSchema, type RubricData } from '#lib/domain/grading.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { rubricResponse } from '#lib/teaching/action-responses.js';
	import { completeGradingSelection, gradingSelectionQuery } from '#lib/domain/grading-selection.js';
	import {
		rubricEditorSchema,
		rubricInputPath,
		rubricToDomain,
		rubricToInput,
		savedDeadlineDates,
		moveRubricItem,
		rubricMaximumLabel,
		rubricSectionMaximum,
		syncRubricSections,
		type RubricEditorInput
	} from '#lib/grading/rubric-form.js';
	import RubricField from './RubricField.svelte';
	import RubricAssessmentEditor from './RubricAssessmentEditor.svelte';
	import RubricSectionIndex from './RubricSectionIndex.svelte';
	import RubricResults from './RubricResults.svelte';
	import RubricSimulation from './RubricSimulation.svelte';
	import RubricSummary from './RubricSummary.svelte';

	let { data, scoreRanges }: { data: RubricData; scoreRanges: Record<string, number> } = $props();
	// Route refreshes cannot replace the editable store. Only an explicit reload does so.
	const initial = untrack(() => data);
	let saved = $state.raw(initial);
	let dates = $state.raw(savedDeadlineDates(initial));
	const schema = rubricEditorSchema(() => dates);
	const form = superForm<RubricEditorInput, string>(
		defaults<RubricEditorInput, string>(rubricToInput(initial), zod4(schema)),
		{
			id: 'module-rubric',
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
	const actionTransport = createFormActionTransport(form);
	const actionPath = resolve('/enseignant/modules/[moduleId]/bareme', { moduleId: initial.module.id }) + '?/saveRubric';
	const { form: formData, errors, allErrors } = form;
	const requestedSection = (parameter: string | null, sections: { id: string }[]) =>
		sections.find((item) => item.id === parameter)?.id;
	let assessmentId = $state('');
	async function jump(id: string) {
		await tick();
		const target = document.getElementById(id);
		const details = target?.closest('details');
		if (details) details.open = true;
		target?.focus({ preventScroll: true });
		target?.scrollIntoView({ block: 'start' });
	}
	function jumpToSave() {
		const actions = document.getElementById('rubric-actions');
		if (!actions) return;
		actions.focus({ preventScroll: true });
		// Blur validation can insert a summary above the form before the next paint.
		requestAnimationFrame(() => {
			if (document.activeElement === actions) actions.scrollIntoView({ block: 'end', behavior: 'instant' });
		});
	}
	async function editSection(id: string) {
		assessmentId = id;
		await tick();
		document.getElementById('assessment-' + id + '-title')?.focus();
	}
	afterNavigate(({ to }) => {
		if (!to || to.url.pathname !== page.url.pathname) return;
		const target = requestedSection(to.url.searchParams.get('evaluation'), $formData.assessments);
		const anchor = to.url.hash.slice(1);
		if (
			anchor.startsWith('echeances') ||
			anchor.startsWith('deadline-') ||
			anchor === 'rubric-calculation' ||
			anchor.startsWith('section-')
		)
			void jump(anchor);
		else if (target && anchor === 'assessment-' + target + '-title') void editSection(target);
		else if (target) void jump('section-' + target);
	});
	let expandedDescriptions = $state<string[]>([]);
	let pending = $state(false);
	let saveUnconfirmed = $state(false);
	let errorMessage = $state('');
	let conflict = $state(false);
	let status = $state('');
	let reviewCount = $state(0);
	let statusKind = $state<'success' | 'info'>('info');
	let summary = $state<HTMLDivElement | null>(null);
	let confirmOpen = $state(false);
	let confirmKind = $state<'leave' | 'reload' | 'cancel'>('leave');
	let removalOpen = $state(false);
	let removalId = $state('');
	let destination = $state<ResolvedPathname>(resolve('/'));
	let allowNavigation = false;
	let baseline = $state(untrack(() => JSON.stringify($formData)));
	const dirty = $derived(JSON.stringify($formData) !== baseline);
	const canSave = $derived(dirty || saveUnconfirmed);
	const invalid = $derived(!schema.safeParse($formData).success);
	const assessments = $derived(
		$formData.assessments.map((assessment) => ({
			...assessment,
			groups: assessment.groups.map((group) => ({ ...group })),
			lines: assessment.lines.map((line) => ({ ...line }))
		}))
	);
	const draft = $derived(rubricToDomain($formData, dates));
	const sections = $derived(
		assessments.map((assessment) => {
			const quiz =
				assessment.kind === 'quiz' && $formData.calculationMode === 'sections' && assessment.purpose === 'graded';
			const points = quiz ? rubricSectionMaximum(assessment, $formData.quizMaxima) : null;
			return {
				id: 'section-' + assessment.id,
				title: assessment.title || 'Nouvelle section',
				maximum: quiz ? (points === null ? 'Maximum à définir' : points + ' pts') : rubricMaximumLabel(assessment)
			};
		})
	);
	const removalAssessment = $derived(assessments.find((assessment) => assessment.id === removalId));
	const removalResults = $derived(
		$formData.results.filter(
			(result) =>
				result.assessmentIds.includes(removalId) ||
				result.components.some((component) => component.assessmentIds.includes(removalId))
		)
	);
	const errorEntries = $derived($allErrors.map(({ path, messages }) => [path, messages[0]] as const));
	async function revalidate() {
		formData.update(syncRubricSections);
		const checkedDraft = JSON.stringify($formData);
		const validated = await form.validateForm({ update: false, focusOnError: false });
		if (JSON.stringify($formData) === checkedDraft) form.errors.set(validated.errors);
	}
	async function addAssessment() {
		const id = crypto.randomUUID();
		const groupId = crypto.randomUUID();
		formData.update((input) =>
			syncRubricSections({
				...input,
				assessments: [
					...input.assessments,
					{
						id,
						title: '',
						kind: 'other',
						purpose: 'graded',
						groups: [{ id: groupId, title: 'Critères' }],
						lines: [{ id: crypto.randomUUID(), groupId, label: '', description: '', maxPoints: 1 }]
					}
				]
			})
		);
		assessmentId = id;
		await tick();
		document.getElementById(`assessment-${id}-title`)?.focus();
	}
	function requestRemoveAssessment(id: string) {
		if (!saved.assessments.some((assessment) => assessment.id === id)) {
			removeAssessment(id);
			return;
		}
		removalId = id;
		removalOpen = true;
	}
	async function removeAssessment(id: string) {
		removalOpen = false;
		const wasSaved = saved.assessments.some((assessment) => assessment.id === id);
		const index = assessments.findIndex((assessment) => assessment.id === id);
		formData.update((input) => ({
			...input,
			assessments: input.assessments.filter((assessment) => assessment.id !== id),
			results: input.results.map((result) => ({
				...result,
				assessmentIds: result.assessmentIds.filter((value) => value !== id),
				components: result.components.map((component) => ({
					...component,
					assessmentIds: component.assessmentIds.filter((value) => value !== id)
				}))
			})),
			contexts: input.contexts.map((context) => ({
				...context,
				deadlines: context.deadlines.filter((deadline) => deadline.assessmentId !== id)
			}))
		}));
		assessmentId = $formData.assessments[Math.min(index, $formData.assessments.length - 1)]?.id ?? '';
		statusKind = 'info';
		status = wasSaved
			? 'Section retirée du brouillon. Vérifiez les résultats concernés, puis enregistrez le barème.'
			: 'Brouillon de section annulé.';
		void revalidate();
		await tick();
		document.getElementById(`assessment-${assessmentId}-title`)?.focus();
	}
	function reorderAssessment(index: number, direction: number) {
		formData.update((input) => ({
			...input,
			assessments: moveRubricItem(input.assessments, index, direction)
		}));
		revalidate();
	}
	function addDeadline(contextId: string, id: string) {
		formData.update((input) => ({
			...input,
			contexts: input.contexts.map((context) =>
				context.id === contextId
					? {
							...context,
							deadlines: [...context.deadlines, { assessmentId: id, dueAt: '', submissionInstructions: '' }]
						}
					: context
			)
		}));
	}
	function removeDeadline(contextId: string, id: string) {
		formData.update((input) => ({
			...input,
			contexts: input.contexts.map((context) =>
				context.id === contextId
					? {
							...context,
							deadlines: context.deadlines.filter((deadline) => deadline.assessmentId !== id)
						}
					: context
			)
		}));
		revalidate();
	}
	function applySaved(value: RubricData) {
		saved = value;
		reviewCount = 0;
		saveUnconfirmed = false;
		dates = savedDeadlineDates(value);
		const input = rubricToInput(value);
		form.reset({ data: input, newState: input });
		baseline = JSON.stringify($formData);
		conflict = false;
		errorMessage = '';
		const previous = assessmentId;
		assessmentId = '';
		expandedDescriptions = [];
		if (previous) void jump('section-' + previous);
	}
	function fieldLabel(path: string) {
		const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
		const labels: Record<string, string> = {
			title: 'Intitulé',
			label: 'Libellé',
			groupId: 'Groupe',
			description: 'Description',
			maxPoints: 'Maximum',
			kind: 'Règle ou type',
			purpose: 'Participation aux résultats',
			weight: 'Poids',
			assessmentIds: 'Sections du calcul',
			dueAt: 'Date de remise',
			submissionInstructions: 'Consignes de remise',
			lines: 'Critères',
			groups: 'Groupes',
			components: 'Composantes',
			expectedRevision: 'Version'
		};
		const subject =
			parts[0] === 'quizMaxima'
				? assessments.find((item) => item.id === $formData.quizMaxima[Number(parts[1])]?.assessmentId)?.title ||
					'Section Quiz'
				: parts[0] === 'assessments'
					? assessments[Number(parts[1])]?.title || 'Section'
					: parts[0] === 'results'
						? $formData.results[Number(parts[1])]?.title || 'Résultat'
						: parts[0] === 'contexts'
							? saved.contexts[Number(parts[1])]?.className || 'Classe'
							: 'Barème';
		return `${subject} · ${labels[parts.at(-1) ?? ''] || 'Champs à vérifier'}`;
	}
	async function showError(path: string) {
		const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
		if (parts[0] === 'assessments') {
			const assessment = assessments[Number(parts[1])];
			if (assessment) {
				assessmentId = assessment.id;
				if (parts[2] === 'lines' && parts[4] === 'description') {
					const line = assessment.lines[Number(parts[3])];
					if (line && !expandedDescriptions.includes(line.id))
						expandedDescriptions = [...expandedDescriptions, line.id];
				}
			}
		}
		await tick();
		const name = path.replace(/\._errors$/, '');
		const element = document.querySelector<HTMLElement>(`[name="${CSS.escape(name)}"]`);
		if (element) {
			let parent = element.parentElement;
			while (parent) {
				if (parent instanceof HTMLDetailsElement) parent.open = true;
				parent = parent.parentElement;
			}
			element.focus();
		} else summary?.focus();
	}
	async function focusErrors() {
		const path = errorEntries[0]?.[0];
		if (path) await showError(path);
		await tick();
		summary?.focus();
	}
	function requestErrors(fields: Record<string, string>) {
		const snapshot = form.capture();
		for (const [rawPath, message] of Object.entries(fields)) {
			let path = rubricInputPath(rawPath).replace(/\.(\d+)(?=\.|$)/g, '[$1]');
			if (!/^(assessments|results|contexts|quizMaxima)(\.|\[|$)/.test(path)) path = '';
			else if (
				/^(assessments|results|contexts)$/.test(path) ||
				/\.(groups|lines|components|assessmentIds|deadlines)$/.test(path)
			)
				path += '._errors';
			setError(snapshot, path as FormPathLeavesWithErrors<RubricEditorInput> | '', message, {
				overwrite: true
			});
		}
		errors.set(snapshot.errors);
	}
	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (pending || !canSave) return;
		pending = true;
		errorMessage = '';
		status = '';
		try {
			const validated = await form.validateForm({ update: true, focusOnError: false });
			if (!validated.valid) {
				await focusErrors();
				return;
			}
			const payload = rubricUpdateSchema.parse({
				...rubricToDomain(validated.data, dates),
				expectedRevision: saved.module.revision
			});
			const value = await actionTransport.submit(actionPath, payload, (payload) => ({
				...rubricResponse(saved.module.id)(payload),
				...rubricSaveReviewSchema.parse(payload)
			}));
			applySaved(value);
			reviewCount = value.reviewRequiredCorrections;
			statusKind = 'success';
			status = reviewCount ? '' : 'Barème enregistré.';
		} catch (error) {
			if (!(error instanceof TeachingRequestError) || !error.decodedServerError) saveUnconfirmed = true;
			if (error instanceof TeachingRequestError) {
				conflict = error.status === 409;
				requestErrors(error.fields);
				errorMessage = conflict
					? 'Le barème ou le calendrier a changé depuis son ouverture. Votre brouillon est conservé. Comparez-le à la version actuelle avant de recharger.'
					: courseErrorMessage('saveRubric', error);
			} else errorMessage = 'Enregistrement impossible. Vos saisies sont conservées ; réessayez.';
			await focusErrors();
		} finally {
			pending = false;
		}
	}
	beforeNavigate((navigation) => {
		if (allowNavigation || (!canSave && !pending)) return;
		navigation.cancel();
		if (navigation.willUnload) return;
		if (navigation.to) {
			destination = (navigation.to.url.pathname +
				navigation.to.url.search +
				navigation.to.url.hash) as ResolvedPathname;
			confirmKind = 'leave';
			confirmOpen = true;
		}
	});
	const returnToModule = $derived(page.url.searchParams.get('retour') === 'module');
	const returnSection = $derived(
		['information', 'preparation', 'resources', 'planning'].includes(page.url.searchParams.get('section') ?? '')
			? page.url.searchParams.get('section')
			: null
	);
	const navigationSelection = $derived(
		completeGradingSelection(
			{
				academicYear: page.url.searchParams.get('annee'),
				classId: page.url.searchParams.get('classe'),
				moduleId: saved.module.id,
				contextId: page.url.searchParams.get('contexte'),
				section: returnSection,
				studentId: page.url.searchParams.get('etudiant')
			},
			saved.contexts
		)
	);
	const returnPath = $derived(`${resolve('/enseignant/notation')}?${gradingSelectionQuery(navigationSelection)}`);
	async function returnToGrid() {
		try {
			const gridPath = returnPath as ResolvedPathname;
			await goto(gridPath);
		} catch {
			if (!confirmOpen) {
				errorMessage = 'Impossible d’ouvrir la page de retour. Vos saisies sont conservées.';
				await focusErrors();
			}
		}
	}
	async function confirmDiscard() {
		if (pending) return;
		confirmOpen = false;
		if (confirmKind === 'cancel') {
			applySaved(saved);
			statusKind = 'info';
			status = 'Modifications annulées.';
		} else if (confirmKind === 'reload') {
			pending = true;
			try {
				await refreshAll();
				applySaved(rubricResponse(saved.module.id)(data));
				status = 'Version actuelle rechargée.';
				statusKind = 'info';
			} catch {
				errorMessage = 'Actualisation impossible. Vos saisies sont conservées ; réessayez.';
				await focusErrors();
			} finally {
				pending = false;
			}
		} else {
			allowNavigation = true;
			try {
				await goto(destination);
			} catch {
				errorMessage = 'Impossible d’ouvrir cette page. Vos saisies sont conservées.';
				await focusErrors();
			} finally {
				allowNavigation = false;
			}
		}
	}
</script>

<ActionNotice message={status} kind={statusKind} />

<div class="rubric-editor page-sections">
	<ModulePageNavigation
		moduleId={saved.module.id}
		moduleTitle={saved.module.title}
		currentPage="rubric"
		classId={navigationSelection.classId}
		contextId={navigationSelection.contextId}
		academicYear={navigationSelection.academicYear}
		studentId={navigationSelection.studentId}
		returnSection={navigationSelection.section}
		rubricReturn={returnToModule ? 'module' : 'notation'}
		disabled={pending}
	>
		<div class="flex min-w-0 flex-wrap items-center justify-between gap-3">
			<div class="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
				<h1 class="page-title">Barème</h1>
				<p class="text-sm wrap-anywhere text-muted-foreground">{saved.module.title}</p>
			</div>
			{#if !returnToModule}
				<Button type="button" variant="outline" class="min-h-11" disabled={pending} onclick={returnToGrid}
					><ArrowLeftIcon data-icon="inline-start" />Retour à la grille</Button
				>
			{/if}
		</div>
	</ModulePageNavigation>
	{#if errorMessage || errorEntries.length}
		<Alert.Root
			variant="destructive"
			bind:ref={summary}
			role={errorEntries.length ? 'group' : 'alert'}
			aria-labelledby="rubric-feedback-title"
			tabindex={-1}
			class="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
		>
			<CircleAlertIcon aria-hidden="true" /><Alert.Title id="rubric-feedback-title"
				>{conflict ? 'Version à comparer' : 'Vérifiez le barème'}</Alert.Title
			>
			<Alert.Description
				><div class="flex flex-col gap-3">
					<p>{errorMessage || 'Vérifiez les champs indiqués. Vos saisies sont conservées.'}</p>
					{#if errorEntries.length}<ul>
							{#each errorEntries as [path, message] (path)}<li>
									<Button
										type="button"
										variant="link"
										class="min-h-11 max-w-full justify-start px-0 text-left whitespace-normal"
										onclick={() => showError(path)}>{fieldLabel(path)} · {message}</Button
									>
								</li>{/each}
						</ul>{/if}
					{#if conflict}<div class="flex flex-wrap gap-3">
							<Button
								href={resolve('/enseignant/modules/[moduleId]/bareme', {
									moduleId: saved.module.id
								})}
								target="_blank"
								rel="noopener"
								variant="outline"
								class="min-h-11">Comparer dans un nouvel onglet</Button
							><Button
								type="button"
								variant="outline"
								class="min-h-11"
								disabled={pending}
								onclick={() => {
									confirmKind = 'reload';
									confirmOpen = true;
								}}>Recharger la version actuelle</Button
							>
						</div>{/if}
				</div></Alert.Description
			>
		</Alert.Root>
	{/if}
	{#if reviewCount && !dirty && !pending}
		<Alert.Root role="status">
			<Alert.Title>Barème enregistré. Les points sont conservés.</Alert.Title>
			<Alert.Description
				>{reviewCount} correction{reviewCount > 1 ? 's' : ''} à revoir dans la grille après la modification des points.</Alert.Description
			>
		</Alert.Root>
	{/if}
	<div class="rubric-layout">
		{#if sections.length}
			<RubricSectionIndex {sections} onJump={jump} />
		{/if}
		<form hidden id="rubric-simulation-inputs" onsubmit={(event) => event.preventDefault()}></form>
		<form
			method="POST"
			id="rubric-form"
			action={actionPath}
			use:actionTransport.enhance
			novalidate
			onsubmit={actionTransport.handleSubmit(save)}
			aria-busy={pending}
		>
			<fieldset disabled={pending} class="min-w-0">
				<section id="rubric-definition" tabindex="-1" aria-label="Évaluations et critères" class="grid min-w-0 gap-8">
					{#each assessments as assessment, assessmentIndex (assessment.id)}
						{@const section = sections[assessmentIndex]}
						{@const editing = assessmentId === assessment.id}
						<section
							id={section.id}
							tabindex="-1"
							aria-labelledby={section.id + '-heading'}
							class="rubric-section grid min-w-0 gap-2"
						>
							<header class="flex min-w-0 flex-wrap items-center justify-between gap-3">
								<div class="flex min-w-0 flex-1 basis-44 flex-wrap items-baseline gap-x-3 gap-y-1">
									<h2 class="panel-title wrap-anywhere" id={section.id + '-heading'}>{section.title}</h2>
									<p class="text-sm wrap-anywhere text-muted-foreground tabular-nums">
										{section.maximum}
										{#if assessment.purpose === 'formative'}
											· Formatif
										{:else if !invalid}
											· {sectionWeightLabel(assessment, draft.results, assessments)}{/if}
									</p>
								</div>
								<Button
									id={'edit-' + assessment.id}
									type="button"
									class="min-h-11"
									variant="outline"
									aria-label={(editing ? 'Terminer' : 'Modifier') + ' · ' + section.title}
									aria-expanded={editing}
									onclick={() => {
										if (editing) assessmentId = '';
										else void editSection(assessment.id);
									}}>{editing ? 'Terminer' : 'Modifier'}</Button
								>
							</header>
							{#if editing}
								<div role="region" aria-label="Modification de la section" class="min-w-0">
									<RubricAssessmentEditor
										{form}
										{assessment}
										{assessmentIndex}
										assessmentCount={assessments.length}
										isSavedAssessment={saved.assessments.some((item) => item.id === assessment.id)}
										{pending}
										bind:expandedDescriptions
										onRemove={() => requestRemoveAssessment(assessment.id)}
										onReorder={(direction) => reorderAssessment(assessmentIndex, direction)}
										onRevalidate={revalidate}
										onStatus={(message) => {
											status = message;
											statusKind = 'info';
										}}
									/>
									{#if canSave}
										<Button
											class="save-jump mt-4 min-h-11 w-full"
											type="button"
											variant="outline"
											aria-controls="rubric-actions"
											onmousedown={(event) => {
												// Keep blur validation from moving the target between pointer down and click.
												if (event.button === 0) event.preventDefault();
											}}
											onclick={jumpToSave}>Aller à l’enregistrement du barème</Button
										>
									{/if}
								</div>
							{:else}
								<div class="min-w-0 border-y bg-card">
									<RubricCriteria {assessment} />
								</div>
							{/if}
						</section>
					{:else}<Empty.Root
							><Empty.Header><Empty.Title>Définissez votre première section</Empty.Title></Empty.Header><Empty.Content
								><Button type="button" class="min-h-11" onclick={addAssessment}
									><PlusIcon data-icon="inline-start" />Ajouter une section</Button
								></Empty.Content
							></Empty.Root
						>{/each}
					{#if assessments.length}
						<Button
							type="button"
							variant="outline"
							class="min-h-11 justify-self-start"
							disabled={assessments.length >= 100}
							onclick={addAssessment}
						>
							<PlusIcon data-icon="inline-start" />Ajouter une section</Button
						>
					{/if}
				</section>
				<details class="mt-8 border-y">
					<summary id="rubric-calculation" class="cursor-pointer py-4 font-semibold">Calcul des résultats</summary>
					<div class="grid min-w-0 gap-4 pb-5">
						<RubricSummary {form} />
						<RubricSimulation rubric={draft} valid={!invalid} {scoreRanges} />
						{#if $formData.calculationMode === 'custom'}
							<details class="mt-6 min-w-0 border-t pt-3">
								<summary class="min-h-11 cursor-pointer py-3 font-medium">Configurer les résultats existants</summary
								><RubricResults {form} />
							</details>
						{/if}
					</div>
				</details>
				<details>
					<summary id="echeances" class="cursor-pointer py-4 font-semibold">Dates et consignes de remise</summary>
					<div class="pb-5">
						<Form.Fieldset {form} name="contexts" tabindex={-1} class="deadline-section flex min-w-0 flex-col gap-5">
							<Form.Legend class="sr-only">Dates et consignes de remise</Form.Legend>
							{#each $formData.contexts as context, contextIndex (context.id)}
								{@const savedContext = saved.contexts.find((value) => value.id === context.id)}
								<Form.Fieldset
									{form}
									name={`contexts[${contextIndex}].deadlines`}
									id={`echeances-${context.id}`}
									tabindex={-1}
									class="flex min-w-0 flex-col gap-4"
								>
									<Form.Legend class="mb-2 text-muted-foreground">Classe associée</Form.Legend>
									<p class="text-base font-medium wrap-anywhere">
										{savedContext?.className || 'Classe'}
										{#if savedContext && savedContext.academicYear !== currentAcademicYear()}
											· {savedContext.academicYear}{/if}
									</p>
									{#each context.deadlines as deadline, deadlineIndex (deadline.assessmentId)}
										<div class="deadline-editor min-w-0">
											<h3 class="mb-3 font-medium wrap-break-word">
												{assessments.find((assessment) => assessment.id === deadline.assessmentId)?.title || 'Section'}
											</h3>
											<Field.FieldGroup class="deadline-fields grid min-w-0 gap-4"
												><RubricField
													{form}
													name={`contexts[${contextIndex}].deadlines[${deadlineIndex}].dueAt`}
													id={`deadline-${context.id}-${deadline.assessmentId}-due`}
													label="Date et heure de remise"
													type="datetime-local"
												/><RubricField
													{form}
													name={`contexts[${contextIndex}].deadlines[${deadlineIndex}].submissionInstructions`}
													required={false}
													id={`deadline-${context.id}-${deadline.assessmentId}-instructions`}
													label="Consignes de remise"
													multiline
													maxlength={10000}
												/></Field.FieldGroup
											>
											<div class="mt-2 flex justify-end">
												<Button
													type="button"
													variant="destructive-ghost"
													class="min-h-11"
													onclick={() => removeDeadline(context.id, deadline.assessmentId)}
													><TrashIcon data-icon="inline-start" />Retirer la date de remise</Button
												>
											</div>
										</div>
									{:else}
										{#if assessments.length === 0}
											<Empty.Root>
												<Empty.Header>
													<Empty.Title>Créez d’abord une évaluation</Empty.Title>
													<Empty.Description>Une échéance est liée à une évaluation.</Empty.Description>
												</Empty.Header>
												<Empty.Content>
													<Button
														type="button"
														class="h-auto min-h-11 max-w-full whitespace-normal"
														onclick={addAssessment}
													>
														<PlusIcon data-icon="inline-start" />Créer une évaluation pour fixer une échéance
													</Button>
												</Empty.Content>
											</Empty.Root>
										{:else}
											<p class="text-sm text-muted-foreground">Aucune date de remise définie pour cette classe.</p>
										{/if}
									{/each}
									<div class="flex flex-wrap gap-2">
										{#each assessments.filter((assessment) => !context.deadlines.some((deadline) => deadline.assessmentId === assessment.id)) as assessment (assessment.id)}<Button
												type="button"
												variant="outline"
												class="h-auto min-h-11 max-w-full wrap-anywhere whitespace-normal"
												onclick={() => addDeadline(context.id, assessment.id)}
												><PlusIcon data-icon="inline-start" />Date · {assessment.title || 'Section sans nom'}</Button
											>{/each}
									</div>
									<Form.FieldErrors />
								</Form.Fieldset>
							{:else}<p class="text-sm text-muted-foreground">
									Rattachez le module à une classe pour définir ses dates de remise.
								</p>{/each}<Form.FieldErrors />
						</Form.Fieldset>
					</div>
				</details>
			</fieldset>
		</form>
	</div>
	{#if canSave || pending}
		<div id="rubric-actions" tabindex="-1" class="editor-save-bar">
			<div role="status" class="min-h-5 text-sm text-muted-foreground">
				{pending
					? 'Enregistrement et recalcul en cours…'
					: invalid
						? 'Corrigez les champs signalés avant d’enregistrer. Vos saisies sont conservées.'
						: saveUnconfirmed
							? 'Enregistrement non confirmé. Réessayez.'
							: 'Modifications non enregistrées.'}
			</div>
			<div class="rubric-actions flex flex-wrap gap-2">
				<Button
					type="button"
					variant="ghost"
					disabled={pending}
					onclick={() => {
						confirmKind = 'cancel';
						confirmOpen = true;
					}}>Annuler les modifications</Button
				>
				<Button type="submit" form="rubric-form" disabled={pending || !canSave}>
					{#if pending}<Spinner data-icon="inline-start" aria-hidden="true" />{/if}{pending
						? 'Enregistrement…'
						: 'Enregistrer le barème'}
				</Button>
			</div>
		</div>
	{/if}
</div>
<AlertDialog.Root bind:open={confirmOpen}
	><AlertDialog.Content class="max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] overflow-y-auto"
		><AlertDialog.Header
			><AlertDialog.Title
				>{confirmKind === 'cancel'
					? 'Annuler les modifications ?'
					: confirmKind === 'reload'
						? 'Recharger le barème ?'
						: 'Quitter le barème ?'}</AlertDialog.Title
			><AlertDialog.Description
				>{confirmKind === 'cancel'
					? 'Toutes les sections retrouveront leur dernière version enregistrée. Les modifications du calcul et des dates seront également annulées.'
					: confirmKind === 'reload'
						? 'La version actuelle remplacera votre brouillon. Les modifications non enregistrées seront perdues.'
						: 'Vos modifications ne sont pas enregistrées. En quittant cette page, vous les perdrez.'}</AlertDialog.Description
			></AlertDialog.Header
		><AlertDialog.Footer
			><AlertDialog.Cancel class="min-h-11">Continuer à modifier</AlertDialog.Cancel><AlertDialog.Action
				class="min-h-11"
				disabled={pending}
				onclick={confirmDiscard}
				>{confirmKind === 'cancel'
					? 'Annuler les modifications'
					: confirmKind === 'reload'
						? 'Recharger et remplacer'
						: 'Quitter sans enregistrer'}</AlertDialog.Action
			></AlertDialog.Footer
		></AlertDialog.Content
	></AlertDialog.Root
>

<AlertDialog.Root bind:open={removalOpen}
	><AlertDialog.Content class="max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] overflow-y-auto"
		><AlertDialog.Header
			><AlertDialog.Title>Retirer « {removalAssessment?.title || 'la section'} » ?</AlertDialog.Title
			><AlertDialog.Description>
				Cette section sera retirée du barème actif, des calculs et des dates de remise lorsque vous cliquerez sur «
				Enregistrer le barème ». Les points déjà enregistrés seront conservés dans l’historique privé des corrections.
				{#if removalResults.length > 0}
					Résultats à vérifier : {removalResults.map((result) => result.title || 'Résultat sans nom').join(', ')}.
				{/if}
			</AlertDialog.Description></AlertDialog.Header
		><AlertDialog.Footer
			><AlertDialog.Cancel class="min-h-11">Conserver la section</AlertDialog.Cancel><AlertDialog.Action
				variant="destructive"
				class="min-h-11"
				disabled={pending}
				onclick={() => removeAssessment(removalId)}>Retirer du brouillon</AlertDialog.Action
			></AlertDialog.Footer
		></AlertDialog.Content
	></AlertDialog.Root
>

<style>
	@media (min-width: 64rem) and (height > 36rem) and (not (any-pointer: coarse)) {
		.rubric-editor :global(.save-jump) {
			display: none;
		}
	}
	@container rubric (max-width: 34rem) {
		.rubric-actions {
			width: 100%;
		}
		.rubric-actions :global(button) {
			flex: 1 1 11rem;
			min-height: 2.75rem;
			white-space: normal;
		}
	}

	@media (min-width: 75rem) {
		.rubric-layout:has(:global(.rubric-index)) {
			display: grid;
			grid-template-columns: minmax(12rem, 20%) minmax(0, 1fr);
			gap: var(--space-sections);
			align-items: start;
		}
		.rubric-layout :global(.rubric-index) {
			position: sticky;
			top: 5rem;
			max-height: calc(100dvh - 6rem);
			overflow-y: auto;
		}
	}
	#rubric-form {
		min-width: 0;
	}
	@media (width < 75rem) {
		.rubric-layout :global(.rubric-index) {
			margin-bottom: 1.5rem;
		}
	}
	.rubric-section,
	summary,
	#rubric-definition {
		scroll-margin-top: 5rem;
	}
	.rubric-section:focus-visible,
	#rubric-definition:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: 4px;
	}
	.rubric-editor :global(.deadline-section > legend) {
		margin-bottom: 0.75rem;
		padding: 0;
	}
	.rubric-editor :global(.deadline-section) {
		scroll-margin-top: 5rem;
	}
	.deadline-editor + .deadline-editor {
		padding-top: 1.25rem;
		border-top: 1px solid var(--border);
	}

	.rubric-editor {
		container: rubric / inline-size;
	}
	.rubric-editor :global([data-fs-field-errors]:empty) {
		display: none;
	}
	@container rubric (min-width: 40rem) {
		.rubric-editor :global(.deadline-fields) {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
	}
	@container criteria (max-width: 35rem) {
		.rubric-editor :global(input),
		.rubric-editor :global(textarea),
		.rubric-editor :global(select) {
			font-size: 1rem;
		}
	}
	@media (pointer: coarse) {
		.rubric-editor :global(input),
		.rubric-editor :global(textarea),
		.rubric-editor :global(select) {
			font-size: 1rem;
		}
	}
</style>
