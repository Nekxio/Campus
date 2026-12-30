<script lang="ts">
	import {
		createModuleEditorSchema,
		friendlyModuleFields,
		moduleEditorFingerprint,
		savedModuleDates,
		toModuleDraft,
		toModuleEditorInput,
		type ModuleEditorInput
	} from './module-editor-input.js';
	import { setCourseRemoval, type CourseRemoval } from './course-removal.js';
	import { reconcileCourseEdits, type CourseEditChoice, type CourseConflict } from './course-reconciliation.js';
	import { cn } from '#lib/utils.js';
	import { currentAcademicYear } from '#lib/domain/academic-year.js';
	import SectionHeader from '#lib/components/shared/SectionHeader.svelte';
	import ModuleTaskNavigation from './ModuleTaskNavigation.svelte';
	import ModulePageNavigation from './ModulePageNavigation.svelte';
	import ModuleInformation from './ModuleInformation.svelte';
	import ModulePreparation from './ModulePreparation.svelte';
	import ActionNotice from '#lib/components/ActionNotice.svelte';
	import { courseErrorMessage } from '#lib/client/form-feedback.js';
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteURL, SvelteURLSearchParams } from 'svelte/reactivity';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import {
		defaults,
		setError,
		superForm,
		type FormPathLeaves,
		type FormPathLeavesWithErrors
	} from 'sveltekit-superforms';
	import { zod as zod4, zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import { afterNavigate, beforeNavigate, goto, invalidate, refreshAll, snapshot } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { page } from '$app/state';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { moduleDraftSchema } from '#lib/domain/teaching.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import {
		captureModuleCreation,
		retainModuleCreation,
		reconcileContextRevisions,
		sameModuleDraft,
		validateModuleDetail,
		type ModuleCreationCommand
	} from '#lib/teaching/module-creation.js';
	import type { EditorData, ModuleDetail, ModuleDraft } from '#lib/teaching/types.js';
	import EditorFields, { nameLimit } from './EditorFields.svelte';
	import LinkEditor from './LinkEditor.svelte';
	import PlanningEditor from './PlanningEditor.svelte';
	import StudentContentEditor from './StudentContentEditor.svelte';
	import CourseReaderEditor from './CourseReaderEditor.svelte';

	let { data }: { data: EditorData } = $props();
	// Keyed by the parent; refreshing route data cannot overwrite an unsaved form.
	const initial = untrack(() => data.module);
	const originYear = untrack(() => {
		const year = page.url.searchParams.get('annee');
		return data.classes.some((item) => item.academicYear === year) ? year : null;
	});
	const originClassId = untrack(() => {
		if (initial) return '';
		const classId = page.url.searchParams.get('classe');
		const year = page.url.searchParams.get('annee');
		return data.classes.find((item) => item.id === classId && (!year || item.academicYear === year))?.id ?? '';
	});
	let fullEditor = $state(false);
	let optionalOpen = $state(false);
	let referencesOpen = $state(false);
	let moduleId = $state(initial?.id ?? null);
	let revision = $state(initial?.revision);
	// Saved instants are metadata, not a second editable calendar store.
	let savedDates = savedModuleDates(initial);
	const editorSchema = createModuleEditorSchema(() => savedDates);
	const form = superForm<ModuleEditorInput, string>(
		defaults<ModuleEditorInput, string>(toModuleEditorInput(initial, originClassId), zod4(editorSchema)),
		{
			id: 'module-draft',
			dataType: 'json',
			validators: zod4Client(editorSchema),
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
	const actionPath = $derived(
		moduleId
			? resolve('/enseignant/modules/[moduleId]', { moduleId }) + '?/saveModule'
			: resolve('/enseignant/modules/nouveau') + '?/createModule'
	);
	const { form: formData, errors, allErrors, submitting } = form;
	let persistedIds = $state(initial?.contexts.map((context) => context.id) ?? []);
	let persistedLessonIds = $state(
		initial?.contexts.flatMap((context) => context.lessons.map((lesson) => lesson.id)) ?? []
	);
	const sectionUrl = $derived(page.shallow?.url ?? page.url);
	const section = $derived(
		['information', 'preparation', 'resources', 'planning'].includes(sectionUrl.searchParams.get('section') ?? '')
			? sectionUrl.searchParams.get('section')!
			: 'information'
	);
	$effect(() => {
		if (section !== 'planning' || sectionUrl.hash !== '#module-add-class') return;
		let cancelled = false;
		void tick().then(() => {
			if (!cancelled) document.getElementById('module-add-class')?.focus();
		});
		return () => {
			cancelled = true;
		};
	});
	let pending = $state(false);
	let errorMessage = $state('');
	let errorTitle = $state('Enregistrement non confirmé');
	let conflict = $state(false);
	let status = $state(untrack(() => (initial && page.state.createdModuleId === initial.id ? 'Cours créé.' : '')));
	let statusKind = $state<'success' | 'warning'>('success');
	let creationConfirmed = $state(false);
	let saveUnconfirmed = $state(false);
	let summary = $state<HTMLDivElement | null>(null);
	let removal = $state.raw<CourseRemoval | null>(null);
	let removalOpen = $state(false);
	setCourseRemoval((request) => {
		removal = request;
		removalOpen = true;
	});
	function confirmRemoval() {
		if (!removalOpen || !removal || !removal.trigger.isConnected || conflict || (pending && !automatic)) return;
		removalOpen = false;
		removal.remove();
	}

	let confirmOpen = $state(false);
	let confirmKind = $state<'leave' | 'reload'>('leave');
	let destination = $state<ResolvedPathname>(resolve('/'));
	let allowNavigation = false;
	let creationCommand: ModuleCreationCommand | undefined;
	let baseEditor = $state.raw(untrack(() => $state.snapshot($formData)));
	let baseline = $state(untrack(() => moduleEditorFingerprint($formData)));
	let conflictVersion = $state.raw<ModuleDetail | null>(null);
	let conflicts = $state.raw<CourseConflict[]>([]);
	let choices = $state<Record<string, CourseEditChoice>>({});
	let online = $state(true);
	onMount(() => {
		online = navigator.onLine;
		const viewport = window.visualViewport;
		const reveal = () => void revealFocusedField(document.activeElement);
		viewport?.addEventListener('resize', reveal);
		return () => viewport?.removeEventListener('resize', reveal);
	});
	let lastAutomatic = '';
	let automatic = $state(false);
	let validationPending = $state(false);
	const dirty = $derived(moduleEditorFingerprint($formData) !== baseline);
	const titleLimit = $derived(nameLimit($formData.title));
	const canSave = $derived(!pending && !titleLimit.exceeded && (moduleId === null || dirty || saveUnconfirmed));
	const privateReferenceCount = $derived(
		Number(Boolean($formData.sourcePath.trim())) + $formData.preparation.sourceLinks.length
	);
	const errorEntries = $derived($allErrors.map(({ path, messages }) => [path, messages[0]] as const));
	const openedClass = $derived(
		data.classes.find((item) =>
			$formData.contexts.some(
				(context) =>
					context.classId === item.id &&
					(item.id === sectionUrl.searchParams.get('classe') ||
						(!sectionUrl.searchParams.has('classe') && context.id === sectionUrl.searchParams.get('contexte')))
			)
		)
	);
	const creationClass = $derived(!moduleId ? data.classes.find((item) => item.id === $formData.addClassId) : undefined);
	const publication = $derived(data.publication);
	const publicationLabel = $derived.by(() => {
		if (!moduleId) return 'Privé jusqu’au partage avec les étudiants.';
		if (!publication?.publicPath) return 'Page non publiée';
		if (publication.continuous) return 'En ligne · mise à jour automatique';
		if (publication.changes === 0) return 'En ligne · version approuvée';
		if (publication.changes === null) return 'En ligne · modifications privées';
		return publication.changes === 1
			? 'En ligne · 1 modification privée'
			: `En ligne · ${publication.changes} modifications privées`;
	});
	const completeEditor = $derived(Boolean(moduleId || fullEditor || section !== 'information'));
	const inlineTitleError = $derived(
		!completeEditor && !errorMessage && errorEntries.length === 1 && errorEntries[0][0] === 'title'
	);
	const toggleEditor = async () => {
		fullEditor = !fullEditor;
		await tick();
		document.getElementById('module-title')?.focus();
	};
	const openedContext = $derived(
		$formData.contexts.find((context) => persistedIds.includes(context.id) && context.classId === openedClass?.id)
	);
	const navigationScope = $derived.by((): Record<string, string> =>
		openedContext ? { classe: openedContext.classId, contexte: openedContext.id } : {}
	);
	const rubricQuery = $derived(new URLSearchParams({ ...navigationScope, section, retour: 'module' }).toString());
	const sections = [
		{ value: 'information', label: 'Informations' },
		{ value: 'preparation', label: 'Références privées' },
		{ value: 'resources', label: 'Contenu étudiant' },
		{ value: 'planning', label: 'Classe et planning' }
	];
	const contentPanels = [
		{ id: 'all', label: 'Tout' },
		{ id: 'links', label: 'Liens' },
		{ id: 'instructions', label: 'Consignes et dossiers' },
		{ id: 'documents', label: 'Documents' },
		{ id: 'exercises', label: 'Exercices' },
		{ id: 'reader', label: 'Présentation' }
	] as const;
	const contentPanel = $derived(
		contentPanels.find((item) => item.id === sectionUrl.searchParams.get('contenu'))?.id ?? 'all'
	);
	// Formsnap assigns the requested control ID after the browser's initial fragment lookup.
	afterNavigate(async ({ type, to }) => {
		if (type !== 'enter' || !to?.url.hash || to.scroll?.y) return;
		const [entry] = performance.getEntriesByType('navigation');
		if (!entry || !('type' in entry) || entry.type !== 'navigate') return;
		await tick();
		if (window.scrollY || document.activeElement !== document.body) return;
		const field = document.getElementById(to.url.hash.slice(1));
		if (field?.matches('#module-form [data-fs-control]')) field.focus();
	});
	// Shallow filter changes keep focus and skip SvelteKit's default scroll restoration.
	snapshot({
		capture: () => (section === 'resources' ? window.scrollY : null),
		restore: (top) => {
			if (top !== null) void tick().then(() => window.scrollTo(0, top));
		}
	});
	const selectContent = async (id: string) => {
		if (contentPanel === id) return;
		const destination = new SvelteURL(sectionUrl.href);
		destination.hash = '';
		if (id === 'all') destination.searchParams.delete('contenu');
		else destination.searchParams.set('contenu', id);
		await goto((destination.pathname + destination.search) as ResolvedPathname, {
			shallow: true,
			reset: false,
			state: page.state
		});
	};

	const selectSection = async (value: string) => {
		if (value === section || !sections.some((item) => item.value === value)) return;
		const destination = new SvelteURL(sectionUrl.href);
		destination.searchParams.set('section', value);
		const path = `${destination.pathname}${destination.search}${destination.hash}` as ResolvedPathname;
		await goto(path, { shallow: true, reset: false, state: page.state });
	};

	function applySaved(value: ModuleDetail) {
		creationConfirmed = false;
		saveUnconfirmed = false;
		moduleId = value.id;
		revision = value.revision;
		savedDates = savedModuleDates(value);
		form.reset({ data: toModuleEditorInput(value), newState: toModuleEditorInput(value) });
		persistedIds = value.contexts.map((context) => context.id);
		persistedLessonIds = value.contexts.flatMap((context) => context.lessons.map((lesson) => lesson.id));
		conflict = false;
		errorMessage = '';
		baseEditor = $state.snapshot($formData);
		baseline = moduleEditorFingerprint($formData);
		conflictVersion = null;
		conflicts = [];
		choices = {};
	}
	function sectionFor(path: string) {
		if (path.startsWith('preparation.workDrafts')) return 'resources';
		if (path.startsWith('preparation.progression') || path.startsWith('contexts') || path === 'addClassId')
			return 'planning';
		if (path.startsWith('resources') || path.startsWith('studentContent') || path.startsWith('readerSettings'))
			return 'resources';
		if (path.startsWith('preparation') || path === 'sourcePath') return 'preparation';
		return 'information';
	}
	function fieldLabel(path: string) {
		const parts = path
			.replace(/\[(\d+)\]/g, '.$1')
			.split('.')
			.filter((part) => part !== '_errors');
		const labels: Record<string, string> = {
			title: 'Nom du cours',
			description: 'Description',
			objectives: 'Objectifs pédagogiques',
			sourcePath: 'Dossier source local',
			label: 'Intitulé',
			url: 'Lien HTTPS',
			kind: 'Type de lien',
			contexts: 'Classe et planning',
			resources: 'Supports et liens',
			readerSettings: 'Présentation du cours',
			source: 'Afficher dans',
			destination: 'Destination du renvoi',
			anchor: 'Ancre de destination',
			sourceAnchor: 'Ancre d’origine',
			sourceLinks: 'Références privées',
			startsAt: 'Début de la séance',
			endsAt: 'Fin de la séance',
			recap: 'Récapitulatif',
			toDo: 'À faire',
			classId: 'Classe associée',
			studentContent: 'Consignes et exercices',
			instructions: 'Consignes',
			projectInstructions: 'Consignes du projet',
			semester: 'Semestre',
			resourceIds: 'Fichiers et liens associés',
			practice: 'Quiz d’entraînement',
			prompt: 'Énoncé de la question',
			answer: 'Bonne réponse',
			alternatives: 'Autres choix',
			explanation: 'Explication',
			quizLineIds: 'Quiz associés au barème',
			criteria: 'Critères d’évaluation',
			deliverables: 'Livrables attendus',
			assignmentUrl: 'Lien de dépôt externe',
			exerciseIds: 'Ateliers de la séance',
			dossiers: 'Dossiers à remettre',
			exercises: 'Exercices non notés',
			assessmentId: 'Évaluation du dossier',
			solution: 'Corrigé',
			code: 'Code du corrigé',
			lessons: 'Séances',
			expectedRevision: 'Version du cours',
			addClassId: 'Classe à associer'
		};
		if (parts.join('.') === 'studentContent.instructions') return 'Consignes générales';
		if (parts[0] === 'objectives') return labels.objectives;
		if (parts[0] === 'studentContent' && (parts[1] === 'exercises' || parts[1] === 'dossiers') && parts[2])
			return `${parts[1] === 'exercises' ? 'Exercice' : 'Dossier'} ${Number(parts[2]) + 1} · ${parts.at(-1) === 'title' ? 'Titre' : (labels[parts.at(-1) ?? ''] ?? 'Contenu')}`;
		if (parts[0] === 'resources' && parts[1])
			return `Support ${Number(parts[1]) + 1} · ${labels[parts.at(-1) ?? ''] ?? 'Lien'}`;
		if (parts[1] === 'progression' || parts[1] === 'workDrafts')
			return `${parts[1] === 'progression' ? 'Progression' : 'Travail en préparation'} ${parts[2] ? Number(parts[2]) + 1 : ''} · ${parts.at(-1) === 'title' ? 'Intitulé' : (labels[parts.at(-1) ?? ''] ?? 'Contenu')}`;
		if (parts[1] === 'sourceLinks' && parts[2])
			return `Référence ${Number(parts[2]) + 1} · ${labels[parts.at(-1) ?? ''] ?? 'Lien'}`;
		if (parts[0] === 'contexts' && parts[1]) {
			const context = $formData.contexts[Number(parts[1])];
			const item = data.classes.find((value) => value.id === context?.classId);
			const label = parts[2] === 'lessons' && parts[3] ? `Séance ${Number(parts[3]) + 1} · ` : '';
			return `${item?.name ?? 'Classe'} · ${label}${parts.at(-1) === 'title' ? 'Intitulé' : (labels[parts.at(-1) ?? ''] ?? 'Planning')}`;
		}
		return labels[parts.at(-1) ?? ''] ?? 'Cours';
	}
	const conflictLabel = (parts: string[]) => {
		let cursor: unknown = $formData;
		const indexed: string[] = [];
		for (const part of parts) {
			if (Array.isArray(cursor)) {
				const index = cursor.findIndex(
					(item) => typeof item === 'object' && item !== null && (item.id === part || item.assessmentId === part)
				);
				if (index < 0) return fieldLabel(indexed.join('.'));
				indexed.push(String(index));
				cursor = cursor[index];
			} else {
				indexed.push(part);
				cursor = cursor && typeof cursor === 'object' ? (cursor as Record<string, unknown>)[part] : undefined;
			}
		}
		return fieldLabel(indexed.join('.'));
	};
	function applyRequestErrors(fields: Record<string, string>) {
		const snapshot = form.capture();
		for (const [rawPath, message] of Object.entries(friendlyModuleFields(fields))) {
			let path = rawPath.startsWith('objectives') ? 'objectives' : rawPath.replace(/\.(\d+)(?=\.|$)/g, '[$1]');
			if (
				/^(resources|contexts|preparation\.(sourceLinks|progression|workDrafts)|studentContent\.(dossiers|exercises))$/.test(
					path
				) ||
				/\.(lessons|resourceIds|exerciseIds)$/.test(path)
			)
				path += '._errors';
			if (
				!/^(title|description|objectives|sourcePath|preparation|studentContent|resources|contexts|addClassId|readerSettings)(\.|\[|$)/.test(
					path
				)
			)
				path = '';
			setError(snapshot, path as FormPathLeavesWithErrors<ModuleEditorInput> | '', message, {
				overwrite: true
			});
		}
		errors.set(snapshot.errors);
	}
	const revealErrorSection = async (path: string) => {
		if (path === 'description' || path.startsWith('objectives')) optionalOpen = true;
		if (path === 'sourcePath' || path.startsWith('preparation.sourceLinks')) referencesOpen = true;
		const targetSection = sectionFor(path);
		await selectSection(targetSection);
		if (targetSection === 'resources' && contentPanel !== 'all') await selectContent('all');
	};
	function revalidateField(event: Event) {
		const field = event.target;
		if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
		if ($allErrors.some(({ path }) => path === field.name))
			void form.validate(field.name as FormPathLeaves<ModuleEditorInput>, { update: 'errors' });
	}
	async function focusErrors() {
		if (inlineTitleError) {
			// Restore the fieldset before moving focus to its invalid input.
			pending = false;
			return jumpToError('title');
		}
		if ($allErrors[0]) await revealErrorSection($allErrors[0].path);
		await tick();
		summary?.focus();
	}
	async function jumpToError(path: string) {
		await revealErrorSection(path);
		await tick();
		const name = path.replace(/\.(\d+)/g, '[$1]').replace(/\._errors$/, '');
		const fields = [...document.querySelectorAll<HTMLElement>('#module-form [name]')];
		const target =
			fields.find((field) => field.getAttribute('name') === name) ??
			fields.find(
				(field) =>
					field.getAttribute('name')?.startsWith(`${name}.`) || field.getAttribute('name')?.startsWith(`${name}[`)
			);
		if (target) {
			const details = target.closest('details');
			if (details) details.open = true;
			target.focus();
		} else summary?.focus();
	}
	async function readSavedModule(id: string) {
		const response = await fetch(`/api/teaching/modules/${id}`, { credentials: 'same-origin' });
		if (!response.ok)
			throw new TeachingRequestError(
				response.status,
				'Actualisation impossible. Vos saisies et la tentative de création sont conservées ; réessayez.'
			);
		return validateModuleDetail(await response.json(), id);
	}
	const showVersion = (value: unknown) =>
		value === undefined
			? 'Élément supprimé'
			: typeof value === 'string'
				? value || 'Vide'
				: JSON.stringify(value, null, 2);
	async function refreshSavedCourse() {
		const loaded = data.module;
		if (!loaded) return;
		const newlyAssociated = persistedIds.some((id) => !loaded.contexts.some((context) => context.id === id));
		const refreshPublication = Boolean(publication?.publicPath || newlyAssociated);
		try {
			// A hover or a cancelled navigation may have preloaded an older rubric revision.
			await invalidate(
				(url) =>
					url.href === `campus:rubric-${loaded.id}` || (refreshPublication && url.href === 'campus:editor-publication'),
				true
			);
		} catch {
			statusKind = 'warning';
			status = 'Cours enregistré. L’actualisation de la page est indisponible.';
		}
	}
	const resolveConflict = (saved: ModuleDetail) => {
		const current = toModuleEditorInput(saved);
		const merged = reconcileCourseEdits(baseEditor, $formData, current, choices);
		conflictVersion = saved;
		conflicts = merged.conflicts;
		if (conflicts.length) return;
		applySaved(saved);
		$formData = { ...merged.value, contexts: reconcileContextRevisions(merged.value.contexts, saved) };
		lastAutomatic = '';
		status = dirty ? 'Modifications réunies.' : 'La version enregistrée est à jour.';
		if (!dirty) void refreshSavedCourse();
	};
	const loadConflict = async () => {
		if (!moduleId) return;
		const saved = await readSavedModule(moduleId);
		resolveConflict(saved);
	};
	$effect(() => {
		const fingerprint = moduleEditorFingerprint($formData);
		if (
			!moduleId ||
			!dirty ||
			titleLimit.exceeded ||
			pending ||
			conflict ||
			!online ||
			confirmOpen ||
			saveUnconfirmed ||
			fingerprint === lastAutomatic
		)
			return;
		const timer = setTimeout(() => {
			lastAutomatic = fingerprint;
			void save(undefined, true);
		}, 1100);
		return () => clearTimeout(timer);
	});
	const reconnect = () => {
		online = true;
		lastAutomatic = '';
		if (!dirty || pending || !moduleId) return;
		if (saveUnconfirmed || conflict)
			void loadConflict().catch(() => {
				errorMessage = 'Connexion rétablie. Réessayez de charger la version enregistrée.';
			});
	};
	async function save(event?: SubmitEvent, background = false) {
		event?.preventDefault();
		if (!canSave || conflict || !online) return;
		automatic = background;
		validationPending = false;
		pending = true;
		errorTitle = 'Enregistrement non confirmé';
		status = '';
		statusKind = 'success';
		creationConfirmed = false;
		let updateAttempted = false;
		try {
			// The main save also commits the pending class selection, without requiring
			// the intermediate add action. Keep its ID in the draft for retries/errors.
			if ($formData.addClassId && $formData.contexts.length === 0) {
				const classId = $formData.addClassId;
				if (!data.classes.some((item) => item.id === classId)) {
					applyRequestErrors({ addClassId: 'Choisissez une classe disponible.' });
					await focusErrors();
					return;
				}
				$formData = {
					...$formData,
					addClassId: '',
					contexts: [{ id: crypto.randomUUID(), classId, lessons: [] }]
				};
			}
			const creating = moduleId === null;
			let command = creating ? creationCommand : undefined;
			let payload: ModuleDraft;
			if (command) payload = command.payload;
			else {
				const validated = await form.validateForm({ update: !background, focusOnError: false });
				if (!validated.valid) {
					if (background) {
						validationPending = true;
						return;
					}
					await focusErrors();
					return;
				}
				payload = moduleDraftSchema.parse(toModuleDraft(validated.data, savedDates));
				if (creating) command = creationCommand = captureModuleCreation(crypto.randomUUID(), payload);
			}
			const requestedId = command?.id ?? moduleId;
			if (!requestedId) throw new Error('Missing module identity.');
			const decode = (value: unknown) => validateModuleDetail(value, requestedId);
			updateAttempted = !creating;
			const submittedEditor = $state.snapshot($formData);
			const saved = creating
				? await actionTransport.submit(actionPath, { id: requestedId, draft: payload }, decode)
				: await actionTransport.submit(actionPath, { ...payload, expectedRevision: revision }, decode);
			if (command && !sameModuleDraft(toModuleDraft($formData, savedDates), command.payload)) {
				const contexts = reconcileContextRevisions($formData.contexts, saved);
				moduleId = saved.id;
				revision = saved.revision;
				savedDates = savedModuleDates(saved);
				persistedIds = saved.contexts.map((context) => context.id);
				persistedLessonIds = saved.contexts.flatMap((context) => context.lessons.map((lesson) => lesson.id));
				baseline = moduleEditorFingerprint(toModuleEditorInput(saved));
				$formData = { ...$formData, contexts };
				creationCommand = undefined;
				conflict = false;
				saveUnconfirmed = false;
				errorMessage = '';
				errors.set({});
				creationConfirmed = true;
				status = 'Cours créé.';
				return;
			}
			const editsSinceSubmit = reconcileCourseEdits(submittedEditor, $formData, toModuleEditorInput(saved));
			applySaved(saved);
			if (!creating)
				$formData = {
					...editsSinceSubmit.value,
					contexts: reconcileContextRevisions(editsSinceSubmit.value.contexts, saved)
				};
			creationCommand = undefined;
			if (creating) {
				try {
					allowNavigation = true;
					const createdContext = saved.contexts[0];
					const query = new SvelteURLSearchParams();
					if (createdContext) {
						query.set('classe', createdContext.classId);
						query.set('contexte', createdContext.id);
					}
					const year = data.classes.find((item) => item.id === createdContext?.classId)?.academicYear ?? originYear;
					if (year) query.set('annee', year);
					const createdDestination = (resolve('/enseignant/modules/[moduleId]', {
						moduleId: saved.id
					}) + (query.size ? '?' + query : '')) as ResolvedPathname;
					await goto(createdDestination, { state: { ...page.state, createdModuleId: saved.id } });
				} catch {
					statusKind = 'warning';
					status = 'Cours créé. Vous pouvez continuer à le modifier ici.';
				} finally {
					allowNavigation = false;
				}
			} else if (background) {
				await refreshSavedCourse();
			} else {
				try {
					await refreshAll();
				} catch {
					statusKind = 'warning';
					status = 'Cours enregistré. L’actualisation de la page est indisponible.';
				}
			}
		} catch (error) {
			if (
				updateAttempted &&
				(!(error instanceof TeachingRequestError) || !error.decodedServerError || error.status >= 500)
			)
				saveUnconfirmed = true;
			if (!retainModuleCreation(error)) creationCommand = undefined;
			if (creationCommand) saveUnconfirmed = true;
			if (error instanceof TeachingRequestError) {
				conflict = error.status === 409;
				if (conflict && moduleId && !creationCommand) {
					try {
						await loadConflict();
						if (!conflict) return;
					} catch {
						conflictVersion = null;
					}
				}
				if (conflict && creationCommand) {
					try {
						// Confirm identity only. A newer revision requires the explicit discard decision.
						await readSavedModule(creationCommand.id);
					} catch {
						errorMessage =
							'Actualisation impossible. Vos saisies et la tentative de création sont conservées ; réessayez.';
						await focusErrors();
						return;
					}
				}
				applyRequestErrors(
					Object.fromEntries(Object.entries(error.fields).map(([path, text]) => [path.replace(/^draft\./, ''), text]))
				);
				if (conflict)
					errorMessage = 'Une autre version du cours a été enregistrée. Choisissez les valeurs à conserver.';
				else if (error.status !== 422 || !Object.keys(error.fields).length)
					errorMessage = courseErrorMessage(updateAttempted ? 'saveModule' : 'createModule', error);
			} else errorMessage = 'Enregistrement impossible. Vos saisies sont conservées ; réessayez.';
			if (!background) await focusErrors();
		} finally {
			pending = false;
			automatic = false;
		}
	}
	beforeNavigate((navigation) => {
		if (navigation.shallow && navigation.to?.url.pathname === page.url.pathname) return;
		if (allowNavigation || (!dirty && !pending && !creationCommand && !saveUnconfirmed)) return;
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
	function requestReload() {
		confirmKind = 'reload';
		confirmOpen = true;
	}
	async function confirmDiscard() {
		if (pending) return;
		confirmOpen = false;
		if (confirmKind === 'reload') {
			pending = true;
			try {
				const id = creationCommand?.id ?? moduleId;
				if (!id) throw new Error('No saved module identity.');
				applySaved(await readSavedModule(id));
				creationCommand = undefined;
				status = 'Version actuelle rechargée.';
				await refreshSavedCourse();
			} catch {
				errorTitle = 'Actualisation impossible';
				errorMessage = 'Actualisation impossible. Vos saisies sont conservées ; réessayez.';
				await focusErrors();
			} finally {
				pending = false;
			}
			return;
		}
		allowNavigation = true;
		try {
			await goto(destination);
		} catch {
			errorTitle = 'Navigation impossible';
			errorMessage = 'Impossible d’ouvrir cette page. Vos saisies sont conservées.';
			await focusErrors();
		} finally {
			allowNavigation = false;
		}
	}
	async function cancelEditing() {
		const returnClass = openedClass ?? data.classes.find((item) => item.id === originClassId);
		try {
			await goto(
				returnClass
					? returnClass.academicYear === currentAcademicYear()
						? resolve(`/enseignant/classes?classe=${returnClass.id}`)
						: resolve(`/enseignant/classes/annees?annee=${returnClass.academicYear}`)
					: resolve('/enseignant/modules')
			);
		} catch {
			if (!confirmOpen) {
				errorTitle = 'Navigation impossible';
				errorMessage = 'Impossible d’ouvrir l’accueil. Vos saisies sont conservées.';
				await focusErrors();
			}
		}
	}

	let saveBar = $state<HTMLDivElement | null>(null);

	function retainActionPointer(event: PointerEvent) {
		const target = event.currentTarget;
		if (
			!(target instanceof HTMLElement) ||
			!target.matches('button, summary') ||
			!event.isPrimary ||
			event.button !== 0
		)
			return;
		const bounds = target.getBoundingClientRect();
		// Blur validation can move a control between press and release. Keep the intended click target,
		// but preserve drag-out cancellation rather than firing an action on pointerdown.
		target.setPointerCapture(event.pointerId);
		const releaseOutside = (move: PointerEvent) => {
			if (
				move.pointerId === event.pointerId &&
				(move.clientX < bounds.left ||
					move.clientX > bounds.right ||
					move.clientY < bounds.top ||
					move.clientY > bounds.bottom)
			)
				target.releasePointerCapture(event.pointerId);
		};
		target.addEventListener('pointermove', releaseOutside);
		target.addEventListener(
			'lostpointercapture',
			() => {
				target.removeEventListener('pointermove', releaseOutside);
			},
			{ once: true }
		);
	}

	const revealFocusedField = async (target: EventTarget | null) => {
		if (
			!(target instanceof HTMLElement) ||
			!target.matches('input, textarea, select, button:focus-visible, summary:focus-visible, a:focus-visible') ||
			!target.closest('.module-editor') ||
			saveBar?.contains(target)
		)
			return;
		await tick();
		if (document.activeElement !== target || !saveBar) return;
		const sticky = getComputedStyle(saveBar).position === 'sticky';
		const viewport = window.visualViewport;
		const field = target.getBoundingClientRect();
		const header = document.querySelector<HTMLElement>('.teacher-header');
		const top =
			(viewport?.offsetTop ?? 0) + (header && getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0);
		const edge = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
		const available = sticky ? Math.min(edge, saveBar.getBoundingClientRect().top) : edge;
		const descriptions = (target.getAttribute('aria-describedby') ?? '')
			.split(' ')
			.map((id) => document.getElementById(id))
			.filter((node): node is HTMLElement => Boolean(node && node.getBoundingClientRect().height > 0));
		const bottom = Math.max(
			target.getBoundingClientRect().bottom,
			...descriptions.map((node) => node.getBoundingClientRect().bottom)
		);
		const end = bottom - field.top + 16 <= available - top ? bottom : field.bottom;
		if (field.top < top || end > available) {
			const shift = Math.min(field.top - top - 8, Math.max(0, end - available + 8));
			window.scrollBy({ top: shift, behavior: 'instant' });
		}
	};
</script>

<svelte:window
	ononline={reconnect}
	onoffline={() => {
		online = false;
	}}
	onresize={() => revealFocusedField(document.activeElement)}
/>

{#snippet moduleName()}
	<EditorFields id="module-title" label="Nom du cours" {form} name="title" required limit={titleLimit} />
{/snippet}
{#snippet optionalInformation(compact: boolean)}
	<EditorFields
		id="module-description"
		label="Description"
		multiline
		{compact}
		{form}
		name="description"
		required={false}
		maxlength={20000}
	/>
	<EditorFields
		id="module-objectives"
		label="Objectifs pédagogiques"
		multiline
		{compact}
		{form}
		name="objectives"
		required={false}
		description="Un objectif par ligne."
	/>
{/snippet}

{#snippet saveButton()}
	<Button
		type="submit"
		form="module-form"
		disabled={!canSave || conflict || !online}
		onpointerdown={retainActionPointer}
		>{#if $submitting}<Spinner data-icon="inline-start" aria-hidden="true" />{/if}{$submitting
			? 'Enregistrement…'
			: moduleId
				? 'Enregistrer le cours'
				: 'Créer le cours'}</Button
	>
{/snippet}

{#snippet editorActions()}
	<div class={cn('editor-save-bar', !completeEditor && 'short-save-bar')} bind:this={saveBar}>
		<div role="status" aria-live="polite" class="min-h-5 text-sm text-muted-foreground">
			{!online
				? 'Hors connexion. Vos saisies sont conservées dans cette page.'
				: conflict
					? 'Conflit à résoudre.'
					: $submitting
						? 'Enregistrement…'
						: saveUnconfirmed
							? errorMessage
								? ''
								: 'Enregistrement non confirmé. Vos saisies sont conservées.'
							: titleLimit.exceeded
								? completeEditor
									? 'Raccourcissez le nom du cours dans Informations pour enregistrer.'
									: ''
								: !moduleId
									? dirty
										? 'Modifications non enregistrées.'
										: ''
									: dirty && validationPending
										? 'Saisie conservée. Complétez les champs pour enregistrer.'
										: dirty
											? creationConfirmed
												? 'Cours créé. Vos modifications actuelles restent à enregistrer.'
												: 'Modifications à enregistrer.'
											: pending
												? 'Actualisation du cours…'
												: 'Toutes les modifications sont enregistrées.'}
		</div>
		<div class="flex flex-wrap items-center gap-3">
			<Button
				type="button"
				variant="outline"
				class="min-h-11"
				disabled={pending}
				onpointerdown={retainActionPointer}
				onclick={cancelEditing}>Annuler</Button
			>
			{@render saveButton()}
		</div>
	</div>
{/snippet}

<ActionNotice message={statusKind === 'success' ? status : ''} />

<div class="module-editor page-sections" onfocusin={(event) => revealFocusedField(event.target)}>
	{#if data.module?.needsReview}<Alert.Root role="region" aria-label="Modifications à relire">
			<CircleAlertIcon aria-hidden="true" /><Alert.Title>Modifications à relire</Alert.Title>
			<Alert.Description
				><ul>
					{#each data.module.agentChanges ?? [] as change, index (index)}<li>{change}</li>{/each}
				</ul>
				Consultez les différences et la version visible par les étudiants dans Partage.</Alert.Description
			>
		</Alert.Root>{/if}
	{#snippet moduleHeading()}
		{@const schoolClass = moduleId ? publication?.context : (openedClass ?? creationClass)}
		<div class="module-heading section-header">
			<div class="flex min-w-0 flex-col gap-label">
				<h1 class="min-w-0 page-title">
					{moduleId ? $formData.title || initial?.title : 'Créer un cours'}
				</h1>
				<p class="min-w-0 text-sm text-muted-foreground">
					{#if schoolClass}
						{[
							'className' in schoolClass ? schoolClass.className : schoolClass.name,
							section === 'planning' ||
							publication?.context.archived ||
							schoolClass.academicYear !== currentAcademicYear()
								? schoolClass.academicYear
								: null
						]
							.filter(Boolean)
							.join(' · ')}<span aria-hidden="true">&nbsp;· </span>
					{/if}
					<span>{publicationLabel}</span>
				</p>
				{#if publication?.continuous}
					<p class="max-w-prose text-sm text-muted-foreground">
						La mise à jour automatique concerne le nom, la description, les objectifs, les liens visibles, les
						consignes, les exercices et corrigés, les documents publiés et le suivi des séances. Si vous rendez visible
						un lien masqué ou un document en brouillon, elle s’arrête. La classe garde la version approuvée jusqu’à
						votre validation dans Partage. Les références privées et les documents en brouillon restent confidentiels.
					</p>
				{/if}
			</div>
			{#if !moduleId && fullEditor && section === 'information'}
				<Button
					type="button"
					variant="link"
					class="px-0"
					disabled={pending}
					onpointerdown={retainActionPointer}
					onclick={toggleEditor}>Revenir au formulaire court</Button
				>
			{/if}
			{#if moduleId && publication?.publicPath}
				<div class="section-actions">
					<Button
						variant="outline"
						href={publication.publicPath as ResolvedPathname}
						target="_blank"
						rel="noopener noreferrer"
						disabled={pending}
					>
						<ExternalLinkIcon data-icon="inline-start" aria-hidden="true" />Voir la page publiée
						<span class="sr-only"> · nouvel onglet</span>
					</Button>
				</div>
			{/if}
		</div>
	{/snippet}
	{#if moduleId}
		<ModulePageNavigation
			{moduleId}
			moduleTitle={$formData.title || initial?.title || 'Cours'}
			currentPage="module"
			classId={publication?.context.classId ?? openedContext?.classId}
			contextId={publication?.context.id ?? openedContext?.id}
			academicYear={publication?.context.academicYear ?? openedClass?.academicYear}
			returnSection={section}
			disabled={pending}
		>
			{@render moduleHeading()}
		</ModulePageNavigation>
	{:else}
		{@render moduleHeading()}
	{/if}
	{#if status && statusKind === 'warning'}
		<Alert.Root>
			<CircleAlertIcon aria-hidden="true" />
			<Alert.Title>Enregistrement confirmé</Alert.Title>
			<Alert.Description>{status}</Alert.Description>
		</Alert.Root>
	{/if}
	{#if !inlineTitleError && (errorMessage || errorEntries.length > 0)}
		<Alert.Root
			variant="destructive"
			bind:ref={summary}
			role={errorEntries.length ? 'group' : 'alert'}
			aria-labelledby="module-feedback-title"
			tabindex={-1}
			class="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
		>
			<CircleAlertIcon aria-hidden="true" />
			<Alert.Title id="module-feedback-title"
				>{conflict
					? 'Version à actualiser'
					: errorEntries.length > 0
						? 'Des champs nécessitent votre attention'
						: errorTitle}</Alert.Title
			>
			<Alert.Description>
				<div class="flex flex-col gap-3">
					<p>{errorMessage || 'Vos saisies sont conservées.'}</p>
					{#if errorEntries.length > 0}
						<ul class="flex flex-col gap-1">
							{#each errorEntries as [path, message] (path)}<li>
									<Button
										type="button"
										variant="link"
										class="min-h-11 max-w-full justify-start px-0 text-left whitespace-normal"
										onclick={() => jumpToError(path)}>{fieldLabel(path)} · {message}</Button
									>
								</li>{/each}
						</ul>
					{/if}
					{#if conflict && conflictVersion && conflicts.length}
						{#each conflicts as change (change.key)}
							<fieldset class="min-w-0 space-y-2 border-b pb-3">
								<legend class="font-medium">{conflictLabel(change.path)}</legend>
								<details>
									<summary>Version de départ</summary>
									<pre class="wrap-anywhere whitespace-pre-wrap">{showVersion(change.base)}</pre>
								</details>
								{#each ['local', 'saved'] as which (which)}
									<label class="flex min-h-11 items-start gap-2"
										><input
											type="radio"
											name={change.key}
											checked={choices[change.key] === which}
											onchange={() => (choices[change.key] = which as CourseEditChoice)}
										/>
										<span
											><strong>{which === 'local' ? 'Ma saisie' : 'Version enregistrée'}</strong>
											<span class="block wrap-anywhere whitespace-pre-wrap"
												>{showVersion(which === 'local' ? change.local : change.saved)}</span
											></span
										></label
									>
								{/each}
							</fieldset>
						{/each}
						<Button
							type="button"
							class="self-start"
							disabled={conflicts.some((item) => !choices[item.key]) || pending}
							onclick={() => {
								if (conflictVersion) resolveConflict(conflictVersion);
							}}>Appliquer mes choix</Button
						>
					{/if}
					{#if conflict}<Button
							type="button"
							variant="outline"
							class="min-h-11 self-start"
							disabled={pending}
							onclick={requestReload}>Recharger la version actuelle</Button
						>{/if}
				</div>
			</Alert.Description>
		</Alert.Root>
	{/if}
	<form
		id="module-form"
		method="POST"
		action={actionPath}
		use:actionTransport.enhance
		class="editor-content"
		novalidate
		onsubmit={actionTransport.handleSubmit(save)}
		oninput={revalidateField}
		onselectionchangecapture={({ target }) => {
			if (target instanceof HTMLTextAreaElement && target.name === 'description') void revealFocusedField(target);
		}}
		aria-busy={pending}
	>
		<fieldset disabled={(pending && !automatic) || conflict} class="min-w-0">
			{#if !completeEditor}
				<div class="creation-fields flex min-w-0 flex-col gap-3">
					{@render moduleName()}
					<details bind:open={optionalOpen} class="group min-w-0">
						<summary
							onpointerdown={retainActionPointer}
							class="flex min-h-11 cursor-pointer items-center gap-2 rounded-md text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
						>
							<span>Informations facultatives</span>
							<ChevronDownIcon
								class="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
								aria-hidden="true"
							/>
						</summary>
						<Field.FieldGroup class="mt-4 gap-6">{@render optionalInformation(true)}</Field.FieldGroup>
					</details>
					<Button
						type="button"
						variant="link"
						class="min-h-11 self-start px-0 whitespace-normal"
						onpointerdown={retainActionPointer}
						onclick={toggleEditor}>Ouvrir l’éditeur complet</Button
					>
					{@render editorActions()}
				</div>
			{:else}
				<Tabs.Root
					activationMode="manual"
					orientation="vertical"
					value={section}
					onValueChange={selectSection}
					class="module-layout"
				>
					<ModuleTaskNavigation {section} {sections} onSelect={selectSection} {retainActionPointer} />
					<div class="editor-document">
						<Tabs.Content value="information" class="min-w-0"
							><ModuleInformation {moduleId} {moduleName} {optionalInformation} /></Tabs.Content
						>
						<Tabs.Content value="preparation" class="min-w-0"
							><ModulePreparation
								{form}
								bind:referencesOpen
								{privateReferenceCount}
								{retainActionPointer}
							/></Tabs.Content
						>
						<Tabs.Content value="resources" class="min-w-0">
							<SectionHeader
								title="Contenu étudiant"
								description="Quand la diffusion automatique est activée, les enregistrements mettent à jour la page étudiante. Rendre visible un lien masqué ou un document en brouillon suspend cette diffusion jusqu’à votre validation dans Partage. Les documents en brouillon restent privés."
							/>
							<div class="content-index" role="group" aria-label="Afficher les contenus étudiants">
								{#each contentPanels as item (item.id)}<Button
										type="button"
										variant={contentPanel === item.id ? 'secondary' : 'ghost'}
										size="sm"
										aria-pressed={contentPanel === item.id}
										onpointerdown={retainActionPointer}
										onclick={() => selectContent(item.id)}>{item.label}</Button
									>{/each}
							</div>
							<div class="content-pane">
								{#if contentPanel === 'all' || contentPanel === 'links'}<div id="course-links" tabindex="-1">
										<LinkEditor {form} student />
									</div>{/if}
								{#if contentPanel !== 'reader' && contentPanel !== 'links'}
									<StudentContentEditor
										{form}
										{pending}
										{moduleId}
										continuous={!!publication?.continuous}
										assessments={data.dossierAssessments ?? []}
										panel={contentPanel}
									/>
								{/if}
								{#if contentPanel === 'all' || contentPanel === 'reader'}
									<div id="course-reader-settings" tabindex="-1">
										<CourseReaderEditor {form} assessments={data.dossierAssessments ?? []} />
									</div>
								{/if}
							</div>
						</Tabs.Content>
						<Tabs.Content value="planning" class="min-w-0">
							<SectionHeader title="Classe et planning" description="Organisez les séances de la classe associée." />
							<div class="mt-6">
								{#if moduleId}<Button
										class="mb-6"
										variant="outline"
										disabled={pending}
										href={`${resolve('/enseignant/modules/[moduleId]/bareme', { moduleId })}?${rubricQuery}#echeances${openedContext ? '-' + openedContext.id : ''}`}
										>Régler les échéances des évaluations</Button
									>{/if}
								<PlanningEditor
									{form}
									disabled={pending}
									classes={data.classes}
									{persistedIds}
									{persistedLessonIds}
									planQuizzes={data.planQuizzes}
									managedLessons={data.managedLessons}
								/>
							</div>
						</Tabs.Content>
					</div>
				</Tabs.Root>
			{/if}
		</fieldset>
	</form>
	{#if completeEditor}{@render editorActions()}{/if}
</div>

<AlertDialog.Root bind:open={removalOpen}>
	{#if removal}
		<AlertDialog.Content
			onCloseAutoFocus={(event) => {
				if (!removal) return;
				event.preventDefault();
				const target = removal.trigger.isConnected ? removal.trigger : document.getElementById(removal.returnId);
				removal = null;
				target?.focus();
			}}
		>
			<AlertDialog.Header>
				<AlertDialog.Title>{removal.title}</AlertDialog.Title>
				<AlertDialog.Description>
					{removal.description}
					{#if !removal.privateOnly && moduleId}
						Si la diffusion automatique est activée, la page étudiante sera mise à jour après enregistrement.
					{/if}
				</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>Annuler</AlertDialog.Cancel>
				<AlertDialog.Action
					variant="destructive"
					disabled={conflict || (pending && !automatic)}
					onclick={confirmRemoval}
				>
					Retirer du cours
				</AlertDialog.Action>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	{/if}
</AlertDialog.Root>

<AlertDialog.Root bind:open={confirmOpen}>
	<AlertDialog.Content class="max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] overflow-y-auto">
		<AlertDialog.Header>
			<AlertDialog.Title>{confirmKind === 'reload' ? 'Recharger le cours ?' : 'Quitter le cours ?'}</AlertDialog.Title>
			<AlertDialog.Description
				>{confirmKind === 'reload'
					? 'La version enregistrée remplacera vos saisies actuelles. Les modifications non enregistrées seront perdues.'
					: 'Vos modifications ne sont pas enregistrées. En quittant cette page, vous les perdrez.'}</AlertDialog.Description
			>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-11">Continuer à modifier</AlertDialog.Cancel>
			<AlertDialog.Action class="min-h-11" disabled={pending} onclick={confirmDiscard}
				>{confirmKind === 'reload' ? 'Recharger et remplacer' : 'Quitter sans enregistrer'}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<style>
	.short-save-bar {
		position: static;
		margin-block-start: 0.75rem;
		border: 0;
		padding: 0 0 env(safe-area-inset-bottom, 0px);
		background: transparent;
		gap: 0.5rem;
	}
	.short-save-bar > [role='status'] {
		order: 1;
		width: 100%;
	}
	@media (max-width: 48rem), (any-pointer: coarse) {
		.short-save-bar > div:last-child {
			width: 100%;
		}
		.short-save-bar :global(button[type='submit']) {
			flex: 1;
			min-height: 3.125rem;
		}
	}
	@media (max-width: 37rem) and (min-height: 36rem) {
		.creation-fields:not(:has(details[open])) {
			min-height: min(27rem, calc(100dvh - 15rem));
		}
		.short-save-bar {
			margin-block-start: auto;
		}
	}
	@media (max-height: 32rem) and (min-width: 34rem) {
		.creation-fields:not(:has(details[open])) {
			display: grid;
			grid-template-columns: minmax(0, 1fr) min(39%, 15rem);
			align-items: start;
		}
		.creation-fields:not(:has(details[open])) > details {
			grid-row: 2;
		}
		.short-save-bar {
			margin: 0;
			grid-column: 2;
			grid-row: 1/4;
			padding-block-start: 1.75rem;
		}
		.short-save-bar > div:last-child {
			flex-direction: column;
			align-items: stretch;
		}
	}
	.editor-content {
		min-width: 0;
	}
	.module-editor :global(.module-layout) {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.5rem;
	}
	.module-editor :global([data-slot='native-select']) {
		min-height: 2.75rem;
		font-size: 1rem;
	}
	@media (min-width: 64rem) {
		.module-editor :global(.module-layout) {
			grid-template-columns: clamp(12.5rem, 21%, 16rem) minmax(0, 1fr);
			gap: clamp(1.25rem, 2vw, 2.25rem);
			align-items: start;
		}
	}

	.module-heading .section-actions {
		margin-inline-start: 0;
	}
	.editor-document,
	.creation-fields {
		min-width: 0;
		width: 100%;
		max-width: 62rem;
	}
	.editor-document :global(.section-header > .min-w-0 > .section-title) {
		font: 630 clamp(1.45rem, 2.1vw, 2.05rem)/1.12 var(--font-display, var(--font-ui));
		letter-spacing: -0.02em;
	}

	.content-index {
		display: flex;
		align-items: center;
		gap: 0.22rem;
		flex-wrap: wrap;
		margin-top: 1rem;
	}
	.content-index :global(button) {
		min-height: 44px;
	}
	.content-pane {
		display: grid;
		min-width: 0;
		gap: 2rem;
		margin-top: 1.35rem;
	}

	.creation-fields {
		max-width: 42rem;
	}
</style>
