<script lang="ts">
	import { comparePublicCourses } from '#lib/domain/publication-differences.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import ActionNotice from '#lib/components/ActionNotice.svelte';
	import CopyLink from '#lib/components/shared/CopyLink.svelte';
	import { courseErrorMessage } from '#lib/client/form-feedback.js';
	import ModulePageNavigation from '#lib/components/teaching/ModulePageNavigation.svelte';
	import { tick, untrack, onMount } from 'svelte';
	import { SvelteURL } from 'svelte/reactivity';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { page } from '$app/state';
	import { currentAcademicYear } from '#lib/domain/academic-year.js';
	import { defaults, setError, superForm, type FormPathLeavesWithErrors } from 'sveltekit-superforms';
	import { zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import LockKeyholeIcon from '@lucide/svelte/icons/lock-keyhole';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import UsersIcon from '@lucide/svelte/icons/users';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import PublicationPanel from './PublicationPanel.svelte';
	import {
		complementaryResources,
		editorPublicationDecisionSchema,
		publicationReceiptSchema,
		publicationSections,
		type EditorPublicationDecision,
		type PublicationReceipt,
		type PublicationReviewData,
		type PublicationSelection,
		type PublicationSnapshot
	} from '#lib/domain/publication.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { formatTeachingDate } from '#lib/teaching/calendar.js';
	import PublicCourse from './PublicCourse.svelte';
	import { courseLocation, courseUrl } from './course-navigation.js';
	import PublicationPreparationReview from './PublicationPreparationReview.svelte';
	import { readPublicationReview } from './read-publication-review.js';
	import { publicationSectionFromHash, type PublicationSectionId } from './section-navigation.js';

	let { data }: { data: PublicationReviewData } = $props();
	// The reviewed projection changes only after deliberate navigation or refresh.
	let review = $state.raw(untrack(() => data));
	const selected = $derived(review.selected);
	const academicYear = currentAcademicYear();
	const currentContexts = $derived(
		review.contexts.filter((context) => !context.archived && context.academicYear === academicYear)
	);
	const historicalContext = $derived(
		!!selected && (selected.context.archived || selected.context.academicYear !== academicYear)
	);
	const contextLabel = $derived(
		selected ? `${selected.context.className}${historicalContext ? ` · ${selected.context.academicYear}` : ''}` : ''
	);
	const decisionDate = $derived(
		selected?.status === 'published'
			? selected.publishedAt
			: selected?.status === 'unpublished'
				? selected.unpublishedAt
				: null
	);
	const preview = $derived(selected?.draft ?? selected?.published ?? null);
	const publicationMode = $derived(
		selected?.context.archived
			? 'Historique de publication'
			: selected?.status === 'draft'
				? 'Première publication'
				: selected?.status === 'published'
					? selected.continuous
						? 'Diffusion automatique'
						: 'Activation de la diffusion'
					: 'Remise en ligne'
	);
	const idPrefix = $derived(`review-${selected?.context.id ?? review.module.id}`);
	const sections = $derived(
		preview?.objectives.length
			? [{ id: 'objectives', label: 'Objectifs du cours' } as const, ...publicationSections]
			: publicationSections
	);
	const returnSection = $derived(
		['information', 'preparation', 'resources', 'planning'].includes(page.url.searchParams.get('section') ?? '')
			? page.url.searchParams.get('section')
			: null
	);

	const comparisonBase = $derived(selected?.changed ? selected.published : (selected?.previous ?? null));
	let differenceLimit = $state(30);
	const differences = $derived(comparisonBase && preview ? comparePublicCourses(comparisonBase, preview) : []);
	const identityChanged = $derived(
		!!selected?.draft &&
			!!comparisonBase &&
			JSON.stringify([selected.draft.title, selected.draft.description, selected.draft.objectives]) !==
				JSON.stringify([comparisonBase.title, comparisonBase.description, comparisonBase.objectives])
	);
	const initialCommand = untrack(() => commandFor(data.selected, 'publish', '00000000-0000-4000-8000-000000000000'));
	const decisionForm = superForm<EditorPublicationDecision>(
		defaults(initialCommand, zod4Client(editorPublicationDecisionSchema)),
		{
			id: 'publication-decision',
			dataType: 'json',
			invalidateAll: false,
			validators: zod4Client(editorPublicationDecisionSchema),
			applyAction: 'never',
			resetForm: false,
			// Section navigation and decision feedback manage focus explicitly.
			scrollToError: 'off',
			taintedMessage: false
		}
	);
	const transport = createFormActionTransport(decisionForm);
	const { form: commandData, errors: commandErrors, allErrors } = decisionForm;
	const sectionUrl = $derived(page.shallow?.url ?? page.url);
	const requestedSection = $derived(courseLocation(sectionUrl, idPrefix).tab);
	const activeSection = $derived(sections.find(({ id }) => id === requestedSection)?.id ?? 'supports');
	let sectionsOpen = $state(false);
	let sectionFocus: string | null = null;
	const activeSectionLabel = $derived(
		sections.find((section) => section.id === activeSection)?.label ?? sections[0].label
	);
	function jumpWithinReview(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const target = document.getElementById(event.currentTarget.hash.slice(1));
		if (!target) return;
		event.preventDefault();
		target.focus({ preventScroll: true });
		target.scrollIntoView({ block: 'start', behavior: 'instant' });
	}
	const focusSection = async (id: string) => {
		await tick();
		const target = document.getElementById(`${idPrefix}-${id}`);
		if (!target) return;
		target.focus({ preventScroll: true });
		const scrollRoot = target.closest<HTMLElement>('[data-course-scroll]');
		// Short sections still belong to the desktop preview's independent viewport.
		if (scrollRoot && getComputedStyle(scrollRoot).overflowY === 'auto') {
			scrollRoot.scrollTo({
				top: scrollRoot.scrollTop + target.getBoundingClientRect().top - scrollRoot.getBoundingClientRect().top - 24,
				behavior: 'instant'
			});
		} else target.scrollIntoView({ block: 'start', behavior: 'instant' });
	};
	const navigateSection = async (id: string, modal = false, replace = false) => {
		if (!preview || !sections.some((section) => section.id === id)) return;
		const section = sections.find((section) => section.id === id);
		if (!section) return;
		const destination = new SvelteURL(courseUrl(sectionUrl, { tab: section.id }, idPrefix), sectionUrl.href);
		if (modal) sectionFocus = id;
		if (destination.href !== sectionUrl.href) {
			await goto(`${destination.pathname}${destination.search}${destination.hash}` as ResolvedPathname, {
				shallow: true,
				reset: false,
				replace,
				state: page.state
			});
		}
		if (modal) sectionsOpen = false;
		else await focusSection(id);
	};
	const selectSection = (event: MouseEvent, id: PublicationSectionId, modal: boolean) => {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		if (!busy) void navigateSection(id, modal);
	};
	const restoreHashSection = async () => {
		if (!preview) return;
		const destination = new SvelteURL(window.location.href);
		if (destination.href !== sectionUrl.href) {
			await goto(`${destination.pathname}${destination.search}${destination.hash}` as ResolvedPathname, {
				shallow: true,
				reset: false,
				replace: true,
				state: page.state
			});
		}
		const id = publicationSectionFromHash(destination.hash, idPrefix);
		if (id && sections.some((section) => section.id === id)) {
			if (!courseLocation(destination, idPrefix).anchor) await focusSection(id);
		} else if (destination.hash) {
			status = 'La section demandée n’est pas disponible. Les supports du cours sont affichés.';
			await navigateSection('supports', false, true);
		}
	};
	afterNavigate((navigation) => {
		if (!preview || !sectionUrl.hash) return;
		const id = publicationSectionFromHash(sectionUrl.hash, idPrefix);
		if (!id || !sections.some((section) => section.id === id)) {
			status = 'La section demandée n’est pas disponible. Les supports du cours sont affichés.';
			void navigateSection('supports', false, true);
		} else if (
			(navigation.type === 'enter' || navigation.type === 'popstate') &&
			!courseLocation(sectionUrl, idPrefix).anchor
		) {
			void focusSection(id);
		}
	});
	function closeSectionsFocus(event: Event) {
		event.preventDefault();
		const id = sectionFocus;
		sectionFocus = null;
		if (id) void focusSection(id);
		else {
			const trigger = document.getElementById('publication-sections-trigger');
			if (trigger?.getClientRects().length) trigger.focus({ preventScroll: true });
			else document.querySelector<HTMLElement>('.desktop-sections [aria-current]')?.focus();
		}
	}
	function closeDesktopSections() {
		if (sectionsOpen && window.matchMedia('(min-width: 64rem)').matches) {
			sectionFocus = activeSection;
			sectionsOpen = false;
		}
	}
	let pending = $state(false);
	let refreshing = $state(false);
	let changingContext = $state(false);
	let hydrated = $state(false);
	onMount(() => {
		hydrated = true;
	});
	const busy = $derived(pending || refreshing || changingContext);
	let confirmOpen = $state(false);
	let publicationState = $state<HTMLDivElement | null>(null);
	let errorMessage = $state('');
	let status = $state('');
	let conflict = $state(false);
	let needsRefresh = $state(false);
	let receipt = $state.raw<PublicationReceipt | null>(null);
	let feedback = $state<HTMLDivElement | null>(null);
	let retry: { signature: string; command: EditorPublicationDecision } | null = null;
	const canPublish = $derived(
		hydrated && !!selected?.draft && !selected.context.archived && !busy && !conflict && !needsRefresh
	);
	const canUnpublish = $derived(hydrated && selected?.status === 'published' && !busy && !conflict && !needsRefresh);

	function commandFor(
		selection: PublicationSelection | null,
		action: EditorPublicationDecision['action'],
		requestId: string
	): EditorPublicationDecision {
		return {
			requestId,
			contextId: selection?.context.id ?? '00000000-0000-4000-8000-000000000000',
			action,
			expectedRevision: selection?.publicationRevision ?? 0,
			moduleRevision: selection?.moduleRevision ?? 1,
			contextRevision: selection?.contextRevision ?? 1,
			classRevision: selection?.classRevision ?? 0,
			confirm: true
		};
	}
	function stateLabel(selection: PublicationSelection) {
		if (selection.status === 'published') return 'Publié';
		if (selection.status === 'unpublished') return 'Dépublié';
		if (selection.status === 'legacy') return 'À republier';
		return 'Non publié';
	}
	function sectionChanged(id: string) {
		if (!preview || !comparisonBase) return false;
		const before = comparisonBase;
		const after = preview;
		const readerParts = (row: PublicationSnapshot) =>
			id === 'supports'
				? [row.reader?.exerciseLinks, row.reader?.moduleHeadings]
				: id === 'dossiers'
					? [row.reader?.dossiers, row.reader?.assessmentNote, row.reader?.pdfTemplate]
					: id === 'ressources'
						? [row.reader?.resourceDescriptions, row.reader?.watchResources]
						: undefined;
		if (JSON.stringify(readerParts(before)) !== JSON.stringify(readerParts(after))) return true;
		if (id === 'objectives') return JSON.stringify(before.objectives) !== JSON.stringify(after.objectives);
		const supports = ({ studentContent, lessonNotes }: PublicationSnapshot) => [
			studentContent.exercises,
			studentContent.referenceDocuments,
			lessonNotes.map(({ id, startsAt, semester, exerciseIds }) => ({ id, startsAt, semester, exerciseIds }))
		];
		if (id === 'supports' && JSON.stringify(supports(before)) !== JSON.stringify(supports(after))) return true;
		const dossiers = ({ studentContent, rubric, deadlines }: PublicationSnapshot) => [
			studentContent.instructions,
			studentContent.projectInstructions,
			studentContent.dossiers,
			studentContent.dossierGuidance,
			rubric,
			deadlines
		];
		if (id === 'dossiers' && JSON.stringify(dossiers(before)) !== JSON.stringify(dossiers(after))) return true;
		if (id === 'ressources')
			return (
				JSON.stringify([complementaryResources(before), before.studentContent.resourceGroups]) !==
				JSON.stringify([complementaryResources(after), after.studentContent.resourceGroups])
			);
		const kinds = id === 'supports' ? ['course'] : ['instructions', 'rubric'];
		return (
			JSON.stringify(before.resources.filter((link) => kinds.includes(link.kind))) !==
			JSON.stringify(after.resources.filter((link) => kinds.includes(link.kind)))
		);
	}
	function applyRequestErrors(fields: Record<string, string>) {
		const snapshot = defaults($commandData, zod4Client(editorPublicationDecisionSchema));
		for (const [path, message] of Object.entries(fields)) {
			const field =
				path in editorPublicationDecisionSchema.shape
					? (path as FormPathLeavesWithErrors<EditorPublicationDecision>)
					: '';
			setError(snapshot, field, message, { overwrite: true });
		}
		$commandErrors = snapshot.errors;
	}
	async function focusFeedback() {
		await tick();
		feedback?.focus();
	}
	function applyReview(next: PublicationReviewData = data) {
		review = next;
		sectionsOpen = false;
		sectionFocus = null;
		$commandData = commandFor(review.selected, 'publish', '00000000-0000-4000-8000-000000000000');
		$commandErrors = {};
		retry = null;
		receipt = null;
		conflict = false;
		needsRefresh = false;
	}
	async function changeContext(contextId: string) {
		if (busy || contextId === selected?.context.id) return;
		changingContext = true;
		errorMessage = '';
		try {
			await goto(
				resolve(
					`/enseignant/modules/[moduleId]/publication?${new URLSearchParams({ contexte: contextId, ...(returnSection ? { section: returnSection } : {}) })}`,
					{ moduleId: review.module.id }
				)
			);
			await tick();
			applyReview();
			status = 'Contexte chargé. Vérifiez son contenu avant de publier.';
		} catch {
			errorMessage = 'Cette classe n’a pas pu être ouverte. La vérification actuelle est conservée.';
			await focusFeedback();
		} finally {
			changingContext = false;
		}
	}
	async function refreshReview() {
		if (busy) return;
		refreshing = true;
		errorMessage = '';
		status = '';
		try {
			const next = await readPublicationReview(review.module.id, selected?.context.id);
			applyReview(next);
			status = 'Version actuelle chargée. Vérifiez à nouveau le contenu avant de publier.';
		} catch {
			needsRefresh = true;
			errorMessage = 'Actualisation impossible. La version que vous avez examinée est conservée.';
			await focusFeedback();
		} finally {
			refreshing = false;
		}
	}
	async function decide(action: EditorPublicationDecision['action']) {
		if (!selected || (action === 'publish' ? !canPublish : !canUnpublish)) return;
		if (action === 'pause' && (!selected.continuous || selected.context.archived)) return;
		confirmOpen = false;
		pending = true;
		errorMessage = '';
		status = '';
		try {
			const base = commandFor(selected, action, '00000000-0000-4000-8000-000000000000');
			const signature = JSON.stringify(base);
			if (retry?.signature !== signature) retry = { signature, command: { ...base, requestId: crypto.randomUUID() } };
			$commandData = retry.command;
			const validated = await decisionForm.validateForm({ update: true, focusOnError: false });
			if (!validated.valid) {
				errorMessage = 'La décision ne peut pas être envoyée. Actualisez les références puis vérifiez le contenu.';
				await focusFeedback();
				return;
			}
			const command = editorPublicationDecisionSchema.parse(validated.data);
			const result = await transport.submit(
				resolve('/enseignant/modules/[moduleId]/publication', { moduleId: review.module.id }) + '?/decidePublication',
				command,
				publicationReceiptSchema.parse
			);
			receipt = result;
			needsRefresh = true;
			try {
				const next = await readPublicationReview(review.module.id, selected.context.id);
				applyReview(next);
				if (action === 'pause')
					status = 'Les prochaines modifications resteront privées. La page étudiante reste en ligne.';
				await tick();
				publicationState?.focus();
			} catch {
				errorMessage =
					'La décision est enregistrée, mais l’actualisation a échoué. Actualisez les références avant une nouvelle décision.';
				await focusFeedback();
			}
		} catch (error) {
			if (error instanceof TeachingRequestError) {
				conflict = error.status === 409;
				applyRequestErrors(error.fields);
				errorMessage = conflict
					? 'Le cours, cette classe ou sa publication a changé. Votre aperçu est conservé. Actualisez les références, puis vérifiez la nouvelle version avant de décider.'
					: action === 'pause'
						? error.message
						: courseErrorMessage(action, error);
			} else
				errorMessage = 'La réponse n’a pas pu être confirmée. Votre aperçu est conservé. Réessayez la même décision.';
			await focusFeedback();
		} finally {
			pending = false;
		}
	}
	async function publish(event: SubmitEvent) {
		event.preventDefault();
		await decide('publish');
	}
</script>

<svelte:window onresize={closeDesktopSections} onhashchange={restoreHashSection} />

{#snippet publishButton()}
	{#if selected && !selected.continuous && !selected.context.archived}
		<Button type="submit" class="h-auto min-h-11 max-w-full whitespace-normal max-lg:w-full" disabled={!canPublish}>
			{#if pending}<Spinner data-icon="inline-start" aria-hidden="true" />{/if}{pending
				? 'Enregistrement…'
				: selected.status === 'published'
					? 'Approuver les contenus et activer la diffusion'
					: 'Activer le partage étudiant'}<ArrowRightIcon data-icon="inline-end" aria-hidden="true" />
		</Button>
	{/if}
{/snippet}

{#snippet refreshButton()}
	<Button
		type="button"
		variant="secondary"
		size="icon"
		class="size-11"
		disabled={busy}
		onclick={refreshReview}
		aria-label="Actualiser les références"
		title="Actualiser les références"
	>
		{#if refreshing}
			<Spinner aria-hidden="true" />
		{:else}
			<RefreshCwIcon aria-hidden="true" />
		{/if}
	</Button>
{/snippet}

{#snippet sectionLinks(modal: boolean)}
	{#each sections as section (section.id)}
		<!-- courseUrl retains the current resolved pathname. -->
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			href={busy
				? undefined
				: hydrated
					? `#${idPrefix}-${section.id}`
					: courseUrl(sectionUrl, { tab: section.id }, idPrefix, { serverPreview: true })}
			aria-disabled={busy || undefined}
			role={busy ? 'link' : undefined}
			tabindex={busy ? -1 : undefined}
			aria-current={activeSection === section.id ? 'location' : undefined}
			onclick={(event) => selectSection(event, section.id, modal)}
			class={cn(
				'review-section-link flex min-h-11 items-center gap-3 rounded-control px-3 py-2 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-disabled:pointer-events-none aria-disabled:opacity-50',
				activeSection === section.id && 'bg-accent font-medium text-accent-foreground'
			)}
		>
			<span class="min-w-0 flex-1">{section.label}</span>
			{#if sectionChanged(section.id)}<Badge variant="secondary">Modifié</Badge>{/if}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/each}
{/snippet}

<ActionNotice message={status} />

<div class="publication-review page-sections">
	<ModulePageNavigation
		moduleId={review.module.id}
		moduleTitle={review.module.title}
		currentPage="publication"
		classId={selected?.context.classId}
		contextId={selected?.context.id}
		academicYear={selected?.context.academicYear}
		{returnSection}
		disabled={busy}
	>
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div class="flex min-w-0 flex-col gap-2">
				<h1 class="page-title">Partage du cours</h1>
				<p class="text-sm text-muted-foreground">{review.module.title}</p>
			</div>
			{#if !selected}{@render refreshButton()}{/if}
		</div>
	</ModulePageNavigation>
	{#if errorMessage || $allErrors.length > 0}
		<Alert.Root
			variant="destructive"
			bind:ref={feedback}
			role={$allErrors.length ? 'group' : 'alert'}
			aria-labelledby="publication-feedback-title"
			tabindex={-1}
			class="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
		>
			<CircleAlertIcon aria-hidden="true" />
			<Alert.Title id="publication-feedback-title"
				>{conflict
					? 'Version à vérifier de nouveau'
					: receipt
						? 'Décision enregistrée'
						: 'Publication interrompue'}</Alert.Title
			>
			<Alert.Description>
				<div class="flex flex-col gap-3">
					<p>{errorMessage}</p>
					{#if $allErrors.length > 0}<ul class="flex list-disc flex-col gap-1 pl-5">
							{#each $allErrors as issue (issue.path)}{#each issue.messages as message (message)}<li>
										{message}
									</li>{/each}{/each}
						</ul>{/if}
					<Button type="button" variant="outline" class="self-start" disabled={busy} onclick={refreshReview}>
						<RefreshCwIcon data-icon="inline-start" aria-hidden="true" />Actualiser les références
					</Button>
				</div>
			</Alert.Description>
		</Alert.Root>
	{/if}
	{#if !review.contexts.length || !selected}
		<Empty.Root variant="surface">
			<Empty.Header>
				<Empty.Media variant="icon"><UsersIcon aria-hidden="true" /></Empty.Media>
				<Empty.Title>Aucune classe pour cette publication</Empty.Title>
				<Empty.Description>Associez une classe au cours, puis revenez vérifier son contenu public.</Empty.Description>
			</Empty.Header>
			<Empty.Content
				><Button
					variant="outline"
					href={`${resolve('/enseignant/modules/[moduleId]', { moduleId: review.module.id })}?section=planning&retour=publication#module-add-class` as ResolvedPathname}
					>Associer une classe</Button
				></Empty.Content
			>
		</Empty.Root>
	{:else}
		<form
			method="POST"
			id="publication-decision"
			novalidate
			use:transport.enhance
			onsubmit={transport.handleSubmit(publish)}
			aria-busy={busy}
			class="decision-form page-sections"
		>
			<Form.Field form={decisionForm} name="action" class="action-field">
				<Form.Control id="publication-action">
					{#snippet children({ props })}
						<Form.Label class="sr-only">Décision de publication</Form.Label>
						<input {...props} type="hidden" bind:value={$commandData.action} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors aria-live="polite" />
			</Form.Field>
			<Field.FieldGroup class="publication-scope border-b pb-5">
				<Field.Field data-invalid={!!$commandErrors.contextId?.length} data-disabled={!hydrated || busy}>
					<Form.Field form={decisionForm} name="contextId" class="context-field">
						<Form.Control id="publication-context">
							{#snippet children({ props })}
								<Form.Label>Classe</Form.Label>
								{#if !historicalContext && currentContexts.length > 1}
									<NativeSelect.Root
										{...props}
										class="context-select"
										disabled={!hydrated || busy}
										bind:value={() => $commandData.contextId, (value) => void changeContext(String(value))}
									>
										{#each currentContexts as context (context.id)}
											<NativeSelect.Option value={context.id}>{context.className}</NativeSelect.Option>
										{/each}
									</NativeSelect.Root>
								{:else}
									<input {...props} type="hidden" bind:value={$commandData.contextId} />
									<output
										aria-label="Classe sélectionnée"
										class="font-medium wrap-anywhere whitespace-normal text-foreground">{contextLabel}</output
									>
								{/if}
							{/snippet}
						</Form.Control>
						{#if historicalContext}
							<Form.Description>
								Gérer cette année dans
								<Button
									variant="link"
									class="min-h-11 px-0"
									href={`${resolve('/enseignant/classes/annees')}?${new URLSearchParams({ annee: selected.context.academicYear })}` as ResolvedPathname}
									>Fin d’année</Button
								>
							</Form.Description>
						{/if}
						<Form.FieldErrors aria-live="polite" />
					</Form.Field>
				</Field.Field>
				<div
					class="publication-state"
					tabindex="-1"
					bind:this={publicationState}
					role="group"
					aria-labelledby="publication-mode"
					aria-describedby="publication-state-description"
				>
					<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
						<h2 id="publication-mode" class="section-title">{publicationMode}</h2>
						<p class="text-sm text-muted-foreground">
							<span>{stateLabel(selected)}</span>
							{#if decisionDate}
								<span>&nbsp;le <time datetime={decisionDate}>{formatTeachingDate(decisionDate)}</time></span>
							{/if}
						</p>
					</div>
					<div id="publication-state-description">
						{#if selected.status === 'published' && !selected.context.archived}
							<p class="state-copy text-muted-foreground">
								{selected.continuous
									? 'Chaque enregistrement actualise la page étudiante. En mode brouillon, elle reste en ligne sans vos prochaines modifications.'
									: selected.changed
										? 'Vérifiez les changements privés avant de les partager. Ensuite, chaque enregistrement actualisera la page étudiante.'
										: 'Seuls les contenus approuvés sont en ligne. Activez la diffusion pour les actualiser à chaque enregistrement.'}
							</p>
						{:else if selected.status === 'unpublished'}
							<p class="state-copy text-muted-foreground">
								La page du cours n’est plus consultable.
								{#if !selected.context.archived}La remise en ligne réactivera les mises à jour automatiques.{/if}
							</p>
						{:else if selected.status === 'draft'}
							<p class="state-copy text-muted-foreground">
								Le cours est privé. Après le partage, chaque enregistrement actualisera la page étudiante.
							</p>
						{/if}
					</div>
				</div>
				<div
					id="publication-actions"
					class="scope-actions scroll-mt-20"
					tabindex="-1"
					role="group"
					aria-label="Actions de publication"
				>
					{#if preview}<a
							href="#course-preview"
							class="inline-flex min-h-11 flex-1 items-center text-sm underline lg:hidden"
							onclick={jumpWithinReview}>Consulter l’aperçu étudiant</a
						>{/if}
					{@render refreshButton()}
					{#if selected.continuous && selected.status === 'published' && !selected.context.archived}
						<Button
							variant="outline"
							type="button"
							class="h-auto min-h-11 whitespace-normal max-lg:w-full"
							disabled={!canUnpublish}
							onclick={() => decide('pause')}>Passer en brouillon</Button
						>
					{/if}
					{@render publishButton()}
				</div>
			</Field.FieldGroup>

			{#if selected.context.archived}
				<Alert.Root
					><Alert.Title>Classe archivée</Alert.Title><Alert.Description
						>Vous pouvez garder la page en ligne ou la dépublier. Vous ne pourrez plus la republier pour cette classe.</Alert.Description
					></Alert.Root
				>
			{:else if selected.status === 'legacy'}
				<Alert.Root
					><Alert.Title>Une nouvelle vérification est nécessaire</Alert.Title><Alert.Description
						>L’ancienne publication n’est pas consultable. Vérifiez cet aperçu puis republiez le cours pour cette
						classe.</Alert.Description
					></Alert.Root
				>
			{/if}
			<div class="review-layout grid min-w-0 gap-groups">
				<aside class="review-rail flex min-w-0 flex-col gap-4" aria-label="Vérification de la publication">
					{#if preview}
						<PublicationPreparationReview
							moduleId={review.module.id}
							selection={selected}
							{returnSection}
							{busy}
							{hydrated}
						/>
					{/if}
					<div class="review-sections flex flex-col gap-3">
						<h2 class="text-lg font-semibold tracking-tight">Contenu à vérifier</h2>
						{#if differences.length}
							{@const comparisonTitle = selected.changed
								? 'Comparer avec la page en ligne'
								: 'Dernières modifications diffusées'}
							<Sheet.Root>
								<Sheet.Trigger>
									{#snippet child({ props })}
										<Button
											{...props}
											type="button"
											variant="outline"
											disabled={!hydrated}
											class="h-auto min-h-11 w-full min-w-0 justify-start text-start whitespace-normal"
											>{comparisonTitle} ({differences.length})</Button
										>
									{/snippet}
								</Sheet.Trigger>
								<PublicationPanel wide>
									<Sheet.Header class="shrink-0 pr-16">
										<Sheet.Title>{comparisonTitle}</Sheet.Title>
										<Sheet.Description>{contextLabel}</Sheet.Description>
									</Sheet.Header>
									<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll the comparison even without interactive controls.) -->
									<div
										role="region"
										aria-label="Détail des modifications"
										tabindex="0"
										class="min-h-0 overflow-y-auto overscroll-contain border-t px-4 pb-6 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-6"
									>
										<ul class="divide-y text-sm">
											{#each differences.slice(0, differenceLimit) as change, index (index)}
												<li class="grid gap-3 py-4">
													<strong class="wrap-anywhere">{change.path}</strong>
													<dl class="grid items-start gap-3 sm:grid-cols-2 sm:gap-4">
														<div class="min-w-0 rounded-control bg-muted/50 p-3">
															<dt class="mb-1 text-xs font-medium text-muted-foreground">Avant</dt>
															<dd class="wrap-anywhere whitespace-pre-wrap">{change.before}</dd>
														</div>
														<div class="min-w-0 rounded-control bg-muted/50 p-3">
															<dt class="mb-1 text-xs font-medium text-muted-foreground">
																{selected.changed ? 'Après activation' : 'En ligne'}
															</dt>
															<dd class="wrap-anywhere whitespace-pre-wrap">{change.after}</dd>
														</div>
													</dl>
												</li>
											{/each}
										</ul>
										{#if differences.length > differenceLimit}
											<Button type="button" class="min-h-11" variant="outline" onclick={() => (differenceLimit += 30)}
												>Afficher la suite</Button
											>
										{/if}
									</div>
								</PublicationPanel>
							</Sheet.Root>
						{/if}

						{#if identityChanged}<Badge variant="secondary">Titre, description ou objectifs modifiés</Badge>{/if}
						{#if preview}
							<nav aria-label="Sections de l’aperçu" class="desktop-sections flex-col gap-1">
								{@render sectionLinks(false)}
							</nav>
							<div class="mobile-sections">
								{#if !hydrated}
									<details class="rounded-control border border-input">
										<summary class="min-h-11 cursor-pointer rounded-control px-3 py-2 text-sm leading-7 font-medium">
											Sections<span class="text-muted-foreground"> · {activeSectionLabel}</span>
										</summary>
										<nav aria-label="Sections de l’aperçu" class="flex flex-col gap-1 px-2 pb-2">
											{@render sectionLinks(false)}
										</nav>
									</details>
								{:else}
									<Sheet.Root bind:open={sectionsOpen}>
										<Sheet.Trigger>
											{#snippet child({ props })}
												<Button
													{...props}
													id="publication-sections-trigger"
													type="button"
													variant="outline"
													class="min-h-11 w-full justify-between gap-3"
													disabled={busy}
												>
													<span class="flex min-w-0 flex-col items-start gap-1 text-left"
														><span>Sections</span><span class="whitespace-normal">{activeSectionLabel}</span></span
													>
													<ChevronDownIcon data-icon="inline-end" aria-hidden="true" />
												</Button>
											{/snippet}
										</Sheet.Trigger>
										<Sheet.Content
											side="bottom"
											class="publication-sections-sheet max-h-[85dvh] min-h-0 gap-0 overflow-y-auto motion-reduce:animate-none motion-reduce:transition-none"
											onCloseAutoFocus={closeSectionsFocus}
										>
											<Sheet.Header class="pr-16">
												<Sheet.Title>Choisir une section</Sheet.Title>
												<Sheet.Description>{contextLabel} · Aperçu privé</Sheet.Description>
											</Sheet.Header>
											<nav aria-label="Sections de l’aperçu" class="flex flex-col gap-1 px-4 pb-6">
												{@render sectionLinks(true)}
											</nav>
										</Sheet.Content>
									</Sheet.Root>
								{/if}
							</div>
						{/if}
					</div>
					{#if selected.status === 'published' || selected.classPath}
						<section class="border-t pt-4" aria-labelledby="public-links">
							<h2 id="public-links" class="mb-3 text-lg font-semibold tracking-tight">Liens étudiants</h2>
							<div class="publication-links grid min-w-0 gap-1">
								{#if selected.status === 'published'}
									<Button class="min-h-11" variant="outline" href={selected.publicPath} target="_blank" rel="noreferrer"
										><ExternalLinkIcon data-icon="inline-start" aria-hidden="true" />Voir la page publiée<span
											class="sr-only"
										>
											· nouvel onglet</span
										></Button
									>
									<CopyLink href={selected.publicPath} label="Copier le lien du cours" disabled={busy} />
								{/if}
								{#if selected.classPath}
									<CopyLink href={selected.classPath} label="Copier le lien de la classe" disabled={busy} />
								{/if}
							</div>
						</section>
					{/if}
					<p class="text-xs leading-relaxed text-muted-foreground">
						L’aperçu exclut les noms des étudiants, les notes individuelles et les commentaires privés.
					</p>
					<p class="text-xs leading-relaxed text-muted-foreground">
						Les droits Drive restent indépendants. Remplacer un fichier partagé modifie aussitôt ce que son lien
						affiche.
					</p>
					{#if selected.status === 'published'}
						<div class="publication-removal" role="group" aria-label="Retirer la publication">
							<Button
								type="button"
								variant="destructive-outline"
								class="min-h-11"
								disabled={!canUnpublish}
								onclick={() => (confirmOpen = true)}>Dépublier</Button
							>
						</div>
					{/if}
				</aside>
				<section
					id="course-preview"
					tabindex="-1"
					class="preview-frame min-w-0"
					aria-label="Aperçu privé du contenu étudiant"
				>
					<div class="preview-label flex min-h-11 flex-wrap items-center gap-2 text-xs text-muted-foreground">
						<LockKeyholeIcon class="size-4" aria-hidden="true" />{selected.draft
							? 'Aperçu étudiant du contenu enregistré'
							: 'Aperçu de la dernière publication · privé'}{#if selected.changed}<Badge variant="secondary"
								>Changements à approuver</Badge
							>{/if}
					</div>
					<!-- The desktop scroll region must be directly reachable by keyboard. -->
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<div
						class="preview-content min-w-0"
						data-course-scroll
						tabindex="0"
						role="region"
						aria-label="Contenu de l’aperçu, défilement au clavier"
					>
						{#if preview}<PublicCourse
								data={{
									contextId: selected.context.id,
									snapshot: preview,
									publishedAt: selected.publishedAt ?? '',
									classPath: selected.classPath
								}}
								preview
								navigation="external"
								bind:activeSection={() => activeSection, (id) => void navigateSection(id)}
							/>{:else}<Empty.Root
								><Empty.Header
									><Empty.Title>Aucun contenu à prévisualiser</Empty.Title><Empty.Description
										>Ce contexte archivé ne possède pas de publication consultable.</Empty.Description
									></Empty.Header
								></Empty.Root
							>{/if}
					</div>
				</section>
			</div>
			{#if preview && !selected.continuous && !selected.context.archived}
				<a
					href="#publication-actions"
					onclick={jumpWithinReview}
					class="inline-flex min-h-11 items-center justify-center rounded-control border border-input px-3 text-center text-sm font-medium lg:hidden"
				>
					Revenir aux actions de publication
				</a>
			{/if}
		</form>
	{/if}
	<p role="status" class="sr-only">
		{pending
			? 'Décision de publication en cours…'
			: refreshing
				? 'Actualisation des références…'
				: changingContext
					? 'Ouverture de la classe…'
					: ''}
	</p>
</div>

<AlertDialog.Root bind:open={confirmOpen}>
	<AlertDialog.Content class="max-h-[calc(100svh-2rem)] overflow-y-auto">
		<AlertDialog.Header>
			<AlertDialog.Title>Dépublier ce cours ?</AlertDialog.Title>
			<AlertDialog.Description
				>La page de {contextLabel} ne sera plus consultable depuis son lien ni depuis la classe. Les fichiers partagés conservent
				leurs droits actuels.</AlertDialog.Description
			>
		</AlertDialog.Header>
		<AlertDialog.Footer
			><AlertDialog.Cancel disabled={busy}>Garder la page publiée</AlertDialog.Cancel><AlertDialog.Action
				variant="destructive"
				disabled={!canUnpublish}
				onclick={() => decide('unpublish')}>Dépublier ce cours</AlertDialog.Action
			></AlertDialog.Footer
		>
	</AlertDialog.Content>
</AlertDialog.Root>

<style>
	.publication-links :global([data-slot='button']) {
		justify-content: flex-start;
		text-align: start;
		width: 100%;
	}
	@media (min-width: 40rem) and (max-width: 63.99rem) {
		.publication-links {
			grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
			align-items: start;
		}
	}
	.publication-removal {
		display: flex;
		padding-top: 1rem;
	}
	@media (min-width: 64rem) {
		.review-rail {
			grid-area: rail;
		}
		.preview-frame {
			grid-area: preview;
		}
	}

	.publication-review :global(.publication-scope) {
		display: grid;
		gap: 0.75rem;
		align-items: center;
	}
	.scope-actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.review-rail {
		padding: 0.25rem 0 1rem;
		background: transparent;
	}
	.preview-frame {
		border-radius: var(--radius-panel);
		border: 1px solid var(--border);
		background: var(--card);
		overflow: clip;
	}
	.preview-label {
		padding: 0.75rem var(--surface-padding);
		background: var(--practice);
		color: var(--practice-foreground);
	}
	.preview-content {
		padding: var(--surface-padding);
	}
	@media (max-width: 39.99rem) {
		.review-rail {
			padding: 0;
		}
	}
	.publication-review {
		padding-bottom: env(safe-area-inset-bottom, 0px);
		overflow-wrap: anywhere;
	}
	.publication-review :global([data-slot='native-select']) {
		min-height: 2.75rem;
		font-size: 1rem;
	}
	.publication-review :global(.context-field) {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.5rem;
	}
	@media (width < 64rem) {
		.publication-review :global(.context-field:has(output)) {
			flex-direction: row;
			align-items: baseline;
			flex-wrap: wrap;
		}
	}
	.publication-review :global(.context-select) {
		width: 100%;
		max-width: 100%;
	}
	.publication-review :global(.context-field [data-slot='form-label']) {
		line-height: 1.25rem;
	}
	.publication-review :global(.context-field [data-slot='form-description']) {
		max-width: 40rem;
		font-size: 0.75rem;
		line-height: 1.5;
	}
	.publication-review :global(.action-field) {
		display: flex;
		flex-direction: column;
		gap: 0;
	}
	.publication-review :global(.action-field:not(:has([data-fs-field-errors]:not(:empty)))) {
		display: none;
	}
	.preview-frame {
		container-type: inline-size;
	}
	.preview-content {
		position: relative;
		scroll-padding: 1.5rem;
		scrollbar-gutter: stable;
	}
	.review-rail {
		align-self: start;
	}
	.desktop-sections {
		display: none;
	}
	.mobile-sections {
		display: block;
	}
	:global(.publication-sections-sheet) {
		padding-bottom: env(safe-area-inset-bottom, 0px);
	}
	/* A previous nonblocking confirmation must not cover the modal's last section link. */
	:global(body:has(.publication-sections-sheet) [data-sonner-toaster]) {
		visibility: hidden;
	}
	:global(.publication-sections-sheet .review-section-link) {
		min-height: 3.25rem;
	}
	.review-section-link {
		min-height: 3.25rem;
	}
	.state-copy {
		font-size: 0.875rem;
		line-height: 1.5;
	}
	@media (min-width: 64rem) {
		.desktop-sections {
			display: flex;
		}
		.mobile-sections {
			display: none;
		}
		.review-layout {
			grid-template-columns: minmax(15rem, 0.82fr) minmax(0, 2fr);
			grid-template-areas: 'rail preview';
			grid-template-rows: auto;
			align-items: start;
		}
		.publication-review :global(.publication-scope) {
			grid-template-columns: minmax(9rem, 0.45fr) minmax(0, 2fr);
			gap: 1rem 2rem;
		}
		.scope-actions {
			grid-column: 2;
		}
	}
	@media (min-width: 80rem) {
		.publication-review :global(.publication-scope) {
			grid-template-columns: minmax(8rem, 0.4fr) minmax(0, 1.5fr) auto;
		}
		.scope-actions {
			grid-column: auto;
		}
		.review-layout {
			grid-template-columns: minmax(17rem, 0.8fr) minmax(0, 2fr);
			gap: 2rem;
			align-items: start;
		}
		.preview-frame {
			display: flex;
			height: min(52rem, calc(100dvh - 10rem));
			min-height: 24rem;
			flex-direction: column;
		}
		.preview-content {
			min-height: 0;
			flex: 1;
			overflow-y: auto;
		}
	}
	@media (min-width: 48rem) and (pointer: fine) {
		.publication-review :global([data-slot='native-select']) {
			font-size: 0.875rem;
		}
	}

	.publication-state {
		display: grid;
		gap: 0.4rem;
		scroll-margin-block-start: 5rem;
	}
	.publication-state h2 {
		font-size: 1.25rem;
	}
	.review-sections {
		border-top: 1px solid var(--border);
		padding-top: 1rem;
	}
	.state-copy {
		max-width: 65ch;
	}
	.publication-removal {
		border-top: 1px solid var(--border);
		margin-top: 0.25rem;
	}
</style>
