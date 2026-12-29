<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { reconcileCourseEdits, type CourseEditChoice } from '#lib/components/teaching/course-reconciliation.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { defaults, setError, superForm, type FormPathLeavesWithErrors } from 'sveltekit-superforms';
	import { zod as zod4, zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import {
		copyQuizContent,
		quizDraftSchema,
		quizDraftWriteSchema,
		quizQuestionSchema,
		type QuizDraft,
		type QuizDraftWrite,
		type QuizQuestion
	} from '#lib/domain/quiz-content.js';
	import {
		changeQuizQuestionType,
		confirmQuizDraftSave,
		createQuizQuestion,
		quizEditorInput,
		selectQuizCorrectOption,
		type QuizEditorInput
	} from '#lib/quizzes/teacher-editor.js';
	import type { QuizWorkspaceData } from '#lib/quizzes/teacher-data.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { formatDurationSeconds, formatDurationInput, parseDurationInput } from '#lib/teaching/duration.js';
	import CorrectionField from '#lib/components/grading/CorrectionField.svelte';
	import ActionNotice from '#lib/components/ActionNotice.svelte';
	import { focusFirstInvalidField } from '#lib/client/form-feedback.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import Minus from '@lucide/svelte/icons/minus';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import QuizCode from '#lib/components/quizzes/QuizCode.svelte';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import Plus from '@lucide/svelte/icons/plus';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Settings from '@lucide/svelte/icons/settings';
	import Trash from '@lucide/svelte/icons/trash-2';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';

	let {
		data,
		initial,
		contextId,
		frozen,
		onSaved,
		onClose
	}: {
		data: QuizWorkspaceData;
		initial: QuizDraft | null;
		contextId: string;
		frozen: boolean;
		onSaved: (quiz: QuizDraft) => void;
		onClose: () => void;
	} = $props();
	const snapshot = untrack(() => ({ data, initial, contextId }));
	const context = snapshot.data.module.contexts.find((entry) => entry.id === snapshot.contextId);
	const contextLabel = snapshot.data.rubric.contexts.find((entry) => entry.id === snapshot.contextId);
	const classLabel = contextLabel
		? `${contextLabel.className}${contextLabel.academicYear !== snapshot.data.academicYear ? ` · ${contextLabel.academicYear}` : ''}`
		: 'Classe';
	const lines = snapshot.data.rubric.assessments
		.filter((section) => section.kind === 'quiz' && section.purpose === 'graded')
		.flatMap((section) =>
			section.lines.map((line) => ({
				...line,
				assessmentId: section.id,
				sectionTitle: section.title
			}))
		);
	const availableLines = lines.filter(
		(line) =>
			!snapshot.data.quizzes.some(
				(quiz) => quiz.contextId === snapshot.contextId && quiz.lineId === line.id && quiz.id !== snapshot.initial?.id
			)
	);
	const input: QuizEditorInput = snapshot.initial
		? quizEditorInput(snapshot.initial)
		: {
				moduleId: snapshot.data.module.id,
				contextId: snapshot.contextId,
				lessonId: null,
				assessmentId: null,
				lineId: null,
				content: snapshot.data.copyContent
					? copyQuizContent(snapshot.data.copyContent, 'Copie · ' + snapshot.data.copyContent.title)
					: { version: 1, title: '', durationSeconds: 600, questions: [createQuizQuestion()] }
			};
	const schema = quizDraftWriteSchema
		.omit({ id: true, requestId: true, expectedRevision: true })
		.superRefine((value, ctx) => {
			const line = availableLines.find(
				(entry) => entry.id === value.lineId && entry.assessmentId === value.assessmentId
			);
			if (value.lineId && (!line || line.maxPoints !== value.content.questions.length))
				ctx.addIssue({
					code: 'custom',
					path: ['lineId'],
					message: 'Le maximum de cette ligne doit être égal au nombre de questions (un point par question).'
				});
			if (value.lessonId && !context?.lessons.some((lesson) => lesson.id === value.lessonId))
				ctx.addIssue({
					code: 'custom',
					path: ['lessonId'],
					message: 'Choisissez une séance de cette classe.'
				});
		});
	const form = superForm<QuizEditorInput, string>(defaults<QuizEditorInput, string>(input, zod4(schema)), {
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
	const { form: formData, allErrors } = form;
	let durationInput = $state(formatDurationInput(input.content.durationSeconds));
	let durationEdited = $state(false);
	const durationSeconds = $derived(parseDurationInput(durationInput));
	const updateDuration = (value: string) => {
		durationInput = value;
		durationEdited = true;
		const seconds = parseDurationInput(value);
		if (seconds !== null) {
			$formData.content.durationSeconds = seconds;
			form.errors.update((errors) => ({
				...errors,
				content: { ...errors.content, durationSeconds: undefined }
			}));
		}
	};
	const stepDuration = (direction: -1 | 1) => {
		const current = durationSeconds ?? $formData.content.durationSeconds;
		const next = direction === 1 ? (Math.floor(current / 30) + 1) * 30 : (Math.ceil(current / 30) - 1) * 30;
		updateDuration(formatDurationInput(Math.max(30, Math.min(14400, next))));
	};
	const formId = $props.id();
	let quizId = $state(snapshot.initial?.id ?? null);
	let revision = $state(snapshot.initial?.revision ?? 0);
	let needsReview = $state(snapshot.initial?.needsReview ?? false);
	let baseline = $state(JSON.stringify(quizEditorInput(input)));
	let online = $state(true);
	let pending = $state(false);
	let pendingCommand = $state.raw<QuizDraftWrite | null>(null);
	let conflict = $state(false);
	let comparison = $state.raw<QuizDraft | null>(null);
	let choices = $state<Record<string, CourseEditChoice>>({});
	let compareOpen = $state(false);
	const differences = $derived(
		comparison
			? reconcileCourseEdits<QuizEditorInput>(
					JSON.parse(baseline),
					quizEditorInput($formData),
					quizEditorInput(comparison)
				).conflicts
			: []
	);
	const fieldTitle = (path: string[]) => {
		const labels: Record<string, string> = {
			title: 'Titre',
			durationSeconds: 'Durée',
			questions: 'Questions',
			options: 'Réponses',
			correctOptionIds: 'Bonnes réponses',
			prompt: 'Énoncé',
			code: 'Extrait de code',
			codeLanguage: 'Langage',
			type: 'Type de question',
			text: 'Texte',
			assessmentId: 'Section notée',
			lineId: 'Ligne du barème',
			lessonId: 'Séance'
		};
		return path
			.filter((part) => part !== 'content')
			.map((part) => {
				if (labels[part]) return labels[part];
				const collection = [...$formData.content.questions, ...(comparison?.content.questions ?? [])];
				const question = collection.find((entry) => entry.id === part);
				if (question) return question.prompt;
				const option = collection.flatMap((entry) => entry.options).find((entry) => entry.id === part);
				return option?.text ?? part;
			})
			.join(' › ');
	};
	const displayValue = (value: unknown, path: string[]) => {
		if (value === null || value === undefined || value === '') return 'Non renseigné';
		if (path.at(-1) === 'durationSeconds' && typeof value === 'number') return formatDurationSeconds(value);
		if (typeof value === 'string') return fieldTitle([value]);
		if (Array.isArray(value))
			return value
				.map((entry) => (typeof entry === 'string' ? fieldTitle([entry]) : (entry.prompt ?? entry.text ?? '')))
				.join(' · ');
		if (typeof value === 'object' && 'prompt' in value) return String(value.prompt);
		if (typeof value === 'object' && 'text' in value) return String(value.text);
		return String(value);
	};
	let errorMessage = $state('');
	let failedSnapshot = $state<string | null>(null);
	let notice = $state('');
	let settingsOpen = $state(false);
	let questionOpen = $state(false);
	let interactive = $state(false);
	let selectedQuestionId = $state<string | null>(null);
	onMount(() => {
		interactive = true;
	});
	let confirmOpen = $state(false);
	let change = $state.raw<{
		title: string;
		description: string;
		type?: QuizQuestion['type'];
		apply: () => void;
	} | null>(null);
	let confirmKind = $state<'leave' | 'reload' | 'close'>('close');
	let destination: ResolvedPathname = resolve('/');
	let allowNavigation = false;
	const serialized = $derived(JSON.stringify(quizEditorInput($formData)));
	const dirty = $derived(serialized !== baseline || (durationEdited && durationSeconds === null));
	const questionIndex = $derived(
		$formData.content.questions.findIndex((question) => question.id === selectedQuestionId)
	);
	const question = $derived($formData.content.questions[questionIndex]);
	const previewIndex = $derived(Math.max(0, questionIndex));
	const previewQuestion = $derived($formData.content.questions[previewIndex]);
	const line = $derived(lines.find((entry) => entry.id === $formData.lineId));
	const lineMismatch = $derived(!!line && line.maxPoints !== $formData.content.questions.length);
	const errorMessages = $derived([...new Set($allErrors.flatMap((entry) => entry.messages))]);
	const typeLabels: Record<QuizQuestion['type'], string> = {
		single: 'Une réponse',
		multiple: 'Plusieurs réponses',
		true_false: 'Vrai / Faux'
	};
	const lessonOptions = [
		{ value: '', label: 'Aucune séance' },
		...(context?.lessons.map((lesson) => ({ value: lesson.id, label: lesson.title })) ?? [])
	];

	const revealErrors = async () => {
		const questionError = $allErrors.find((entry) => entry.path.startsWith('content.questions['));
		const index = questionError?.path.match(/\[(\d+)\]/)?.[1];
		if (index !== undefined) {
			selectedQuestionId = $formData.content.questions[Number(index)]?.id ?? null;
			settingsOpen = false;
			questionOpen = true;
		} else {
			questionOpen = false;
			settingsOpen = true;
		}
		const element = document.getElementById(formId);
		if (element instanceof HTMLFormElement) await focusFirstInvalidField(element);
	};

	const save = async (event?: SubmitEvent, automatic = false) => {
		event?.preventDefault();
		if (pending || conflict || frozen || !online) return;
		if (
			automatic &&
			(needsReview ||
				pendingCommand ||
				durationSeconds === null ||
				!schema.safeParse(quizEditorInput($formData)).success)
		)
			return;
		pending = true;
		if (!pendingCommand) {
			const checked = await form.validateForm({ update: true, focusOnError: false });
			if (durationEdited && durationSeconds === null) {
				setError(checked, 'content.durationSeconds', 'Choisissez une durée de 0:30 à 240:00, par pas de 30 secondes.');
				form.errors.set(checked.errors);
				pending = false;
				await revealErrors();
				return;
			}
			if (!checked.valid) {
				errorMessage = 'Corrigez les champs signalés. Vos saisies sont conservées.';
				pending = false;
				await revealErrors();
				return;
			}
			pendingCommand = {
				...quizEditorInput(checked.data),
				id: quizId ?? crypto.randomUUID(),
				expectedRevision: revision,
				requestId: crypto.randomUUID()
			};
		}
		const command = pendingCommand;
		failedSnapshot = null;
		errorMessage = '';
		notice = '';
		try {
			const saved = await transport.submit(
				resolve('/enseignant/modules/[moduleId]/quiz', { moduleId: command.moduleId }) + '?/saveQuiz',
				command,
				(payload) => confirmQuizDraftSave(command, payload)
			);
			quizId = command.id;
			revision = saved.revision;
			baseline = JSON.stringify(saved.baseline);
			needsReview = false;
			pendingCommand = null;
			onSaved({ id: command.id, ...saved.baseline, revision: saved.revision, needsReview: false, archived: false });
		} catch (cause) {
			failedSnapshot = JSON.stringify(quizEditorInput(command));
			errorMessage = cause instanceof Error ? cause.message : 'Enregistrement non confirmé. Réessayez.';
			if (
				cause instanceof TeachingRequestError &&
				cause.decodedServerError &&
				cause.status >= 400 &&
				cause.status < 500
			) {
				pendingCommand = null;
				conflict = cause.status === 409;
				if (Object.keys(cause.fields).length) {
					const snapshot = form.capture();
					for (const [rawPath, message] of Object.entries(cause.fields)) {
						const path = rawPath.replace(/\.(\d+)(?=\.|$)/g, '[$1]');
						setError(snapshot, path as FormPathLeavesWithErrors<QuizEditorInput>, message, {
							overwrite: true
						});
					}
					form.errors.set(snapshot.errors);
					await revealErrors();
				}
			}
		} finally {
			pending = false;
		}
	};
	$effect(() => {
		const value = serialized;
		if (
			!online ||
			!dirty ||
			pending ||
			pendingCommand ||
			conflict ||
			frozen ||
			needsReview ||
			durationSeconds === null ||
			failedSnapshot === value
		)
			return;
		const timer = window.setTimeout(() => {
			void save(undefined, true);
		}, 1200);
		return () => window.clearTimeout(timer);
	});

	const editQuestion = (id: string) => {
		selectedQuestionId = id;
		questionOpen = true;
	};
	const updateQuestion = (next: QuizQuestion) => {
		$formData.content.questions = $formData.content.questions.map((entry) => (entry.id === next.id ? next : entry));
	};
	const updateQuestionType = (question: QuizQuestion, value: string) => {
		const type = quizQuestionSchema.shape.type.safeParse(value);
		if (!type.success) return;
		const apply = () => updateQuestion(changeQuizQuestionType(question, type.data));
		const replace =
			type.data === 'true_false' &&
			(question.correctOptionIds.length || question.options.some((option) => option.text.trim()));
		if (replace || (type.data === 'single' && question.correctOptionIds.length > 1)) {
			change = {
				type: type.data,
				title: `Modifier le type de la question ${questionIndex + 1} ?`,
				description: replace
					? 'Les choix seront remplacés par Vrai et Faux. Vous devrez indiquer la bonne réponse.'
					: 'Seule la première bonne réponse restera sélectionnée.',
				apply
			};
		} else apply();
	};
	const addQuestion = () => {
		const next = createQuizQuestion();
		$formData.content.questions = [...$formData.content.questions, next];
		editQuestion(next.id);
	};
	const moveQuestion = (index: number, delta: number) => {
		selectedQuestionId = $formData.content.questions[index].id;
		const next = [...$formData.content.questions];
		[next[index], next[index + delta]] = [next[index + delta], next[index]];
		$formData.content.questions = next;
	};
	const removeOption = (optionId: string) => {
		if (question)
			updateQuestion({
				...question,
				options: question.options.filter((option) => option.id !== optionId),
				correctOptionIds: question.correctOptionIds.filter((id) => id !== optionId)
			});
	};
	const changeLine = (lineId: string) => {
		const next = availableLines.find((entry) => entry.id === lineId);
		$formData.lineId = next?.id ?? null;
		$formData.assessmentId = next?.assessmentId ?? null;
	};
	const closeEditor = () => {
		if (dirty || pendingCommand || pending) {
			confirmKind = 'close';
			confirmOpen = true;
		} else onClose();
	};
	const readSaved = async () => {
		const response = await fetch('/api/teaching/quizzes/' + quizId, { credentials: 'same-origin', cache: 'no-store' });
		if (!response.ok) throw new Error('Unavailable saved quiz.');
		const saved = quizDraftSchema.parse(await response.json());
		if (saved.id !== quizId || saved.contextId !== snapshot.contextId || saved.moduleId !== snapshot.data.module.id)
			throw new Error('Unexpected quiz.');
		return saved;
	};
	const compare = async () => {
		if (pending || !quizId) return;
		pending = true;
		try {
			comparison = await readSaved();
			choices = {};
			compareOpen = true;
		} catch {
			errorMessage = 'Comparaison indisponible. Vos modifications sont conservées.';
		} finally {
			pending = false;
		}
	};
	const merge = () => {
		if (
			!comparison ||
			comparison.archived ||
			comparison.revision <= revision ||
			differences.some((entry) => !choices[entry.key])
		)
			return;
		const saved = quizEditorInput(comparison);
		const merged = reconcileCourseEdits<QuizEditorInput>(
			JSON.parse(baseline),
			quizEditorInput($formData),
			saved,
			choices
		);
		if (merged.conflicts.length) return;
		$formData = merged.value;
		if (!durationEdited || durationSeconds !== null)
			durationInput = formatDurationInput(merged.value.content.durationSeconds);
		baseline = JSON.stringify(saved);
		revision = comparison.revision;
		needsReview = comparison.needsReview;
		onSaved(comparison);
		failedSnapshot = null;
		errorMessage = '';
		conflict = false;
		compareOpen = false;
		comparison = null;
	};
	const confirmDiscard = async () => {
		if (pending) return;
		confirmOpen = false;
		if (confirmKind === 'reload') {
			if (!quizId) return;
			pending = true;
			errorMessage = '';
			notice = '';
			try {
				const saved = await readSaved();
				const next = quizEditorInput(saved);
				form.reset({ data: next });
				durationInput = formatDurationInput(next.content.durationSeconds);
				durationEdited = false;
				revision = saved.revision;
				baseline = JSON.stringify(next);
				needsReview = saved.needsReview;
				pendingCommand = null;
				conflict = false;
				errorMessage = '';
				notice = 'Version enregistrée rechargée.';
				onSaved(saved);
			} catch {
				errorMessage = 'Actualisation impossible. Vos saisies sont conservées ; réessayez.';
			} finally {
				pending = false;
			}
		} else if (confirmKind === 'leave') {
			allowNavigation = true;
			await goto(destination);
		} else {
			allowNavigation = true;
			onClose();
		}
	};
	beforeNavigate((navigation) => {
		if (allowNavigation || (!dirty && !pendingCommand && !pending)) return;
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
</script>

<svelte:window bind:online />
{#snippet saveStatus()}<span role="status" class="text-muted-foreground"
		>{initial?.archived
			? 'Archivé'
			: frozen
				? 'Version figée après ouverture d’une salle'
				: !online && dirty
					? 'Hors ligne · modifications en attente'
					: pending
						? 'Enregistrement…'
						: pendingCommand
							? 'Enregistrement à confirmer'
							: dirty
								? 'Modifications non enregistrées'
								: revision > 0
									? 'Enregistré'
									: 'Nouveau brouillon'}</span
	>{/snippet}
{#snippet saveButton()}
	<Button
		type="submit"
		form={formId}
		disabled={!online || pending || conflict || (!dirty && !needsReview && !pendingCommand && revision > 0)}
	>
		{#if pending}<Spinner data-icon="inline-start" />{/if}
		{pending ? 'Enregistrement…' : pendingCommand ? 'Réessayer l’enregistrement' : 'Enregistrer le quiz'}
	</Button>
{/snippet}
<section class="quiz-composer">
	<header class="composer-head">
		<Button variant="ghost" class="-ml-3" onclick={closeEditor}
			><ArrowLeft data-icon="inline-start" />Tous les quiz</Button
		>
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div class="min-w-0 space-y-2">
				<h1 class="page-title">{$formData.content.title || 'Créer un quiz'}</h1>
				<p class="text-sm text-muted-foreground">
					{snapshot.data.module.title} · {classLabel}
				</p>
			</div>
			<div class="flex flex-wrap gap-2">
				<Button
					variant="outline"
					onclick={() => {
						settingsOpen = true;
					}}><Settings data-icon="inline-start" />Paramètres</Button
				>{#if !frozen}{@render saveButton()}{/if}
			</div>
		</div>
	</header>
	<div class="composer-status">
		<p class="text-muted-foreground">
			{$formData.content.questions.length} question{$formData.content.questions.length > 1 ? 's' : ''} · {formatDurationSeconds(
				$formData.content.durationSeconds
			)}
		</p>
		{@render saveStatus()}
	</div>
	{#if needsReview && !initial?.archived}<Alert.Root
			><CircleAlert /><Alert.Title>Quiz importé à vérifier</Alert.Title><Alert.Description
				>Relisez les questions, les bonnes réponses et les paramètres, puis enregistrez pour autoriser son lancement.</Alert.Description
			></Alert.Root
		>{/if}
	{#if initial?.archived}<Alert.Root>
			<CircleAlert /><Alert.Title>Quiz archivé</Alert.Title><Alert.Description
				>Pour le réutiliser, restaurez-le dans les quiz du cours.</Alert.Description
			>
		</Alert.Root>{:else if frozen}<Alert.Root
			><CircleAlert /><Alert.Title>Cette version est figée</Alert.Title><Alert.Description
				>Le rattrapage reprend les questions et les paramètres de la salle ouverte.</Alert.Description
			></Alert.Root
		>{/if}
	{#if lineMismatch}<Alert.Root
			><CircleAlert /><Alert.Title>Barème à ajuster</Alert.Title><Alert.Description
				>Ce quiz comporte {$formData.content.questions.length} question{$formData.content.questions.length > 1
					? 's'
					: ''}. La ligne choisie doit avoir le même maximum ({line?.maxPoints ?? 'aucune ligne'} actuellement).<Button
					variant="outline"
					size="sm"
					class="mt-3"
					href={resolve('/enseignant/modules/[moduleId]/bareme', {
						moduleId: snapshot.data.module.id
					})}>Ouvrir le barème</Button
				></Alert.Description
			></Alert.Root
		>{/if}
	{#if errorMessage || errorMessages.length}<Alert.Root variant="destructive" role="alert"
			><CircleAlert /><Alert.Title>Enregistrement à vérifier</Alert.Title><Alert.Description
				>{#if errorMessage}<p>{errorMessage}</p>{/if}{#if errorMessages.length}<ul
						class="mt-2 list-disc space-y-1 pl-4"
					>
						{#each errorMessages as message (message)}<li>{message}</li>{/each}
					</ul>{/if}{#if conflict && quizId}<Button
						type="button"
						class="mt-3 mr-2"
						variant="outline"
						disabled={pending}
						onclick={compare}>Comparer les versions</Button
					><Button
						variant="outline"
						class="mt-3"
						onclick={() => {
							confirmKind = 'reload';
							confirmOpen = true;
						}}>Recharger la version enregistrée</Button
					>{/if}</Alert.Description
			></Alert.Root
		>{/if}
	<ActionNotice message={notice} />
	<form
		method="POST"
		id={formId}
		use:transport.enhance
		onsubmit={transport.handleSubmit(save)}
		novalidate
		class="space-y-4"
	>
		<div class="questions-spread">
			<div class="question-index">
				<h2>Questions</h2>
				<nav class="question-list" aria-label="Index des questions">
					<ol>
						{#each $formData.content.questions as item, index (item.id)}
							<li>
								<button
									type="button"
									class="question-link"
									disabled={!interactive}
									aria-pressed={item.id === previewQuestion?.id}
									aria-controls={formId + '-question-preview'}
									onclick={() => (selectedQuestionId = item.id)}
								>
									<span><span class="sr-only">Question </span>{index + 1}</span>
									<strong><QuizCode text={item.prompt || 'Question à rédiger'} /></strong>
								</button>
							</li>
						{/each}
					</ol>
				</nav>
				<div class="question-picker">
					<label class="text-sm font-medium" for="quiz-preview-select">Question à consulter</label>
					<NativeSelect.Root
						id="quiz-preview-select"
						disabled={!interactive}
						aria-controls={formId + '-question-preview'}
						class="w-full"
						value={previewQuestion?.id ?? ''}
						onchange={(event) => (selectedQuestionId = event.currentTarget.value)}
					>
						{#each $formData.content.questions as item, index (item.id)}<NativeSelect.Option value={item.id}
								>{index + 1}. {item.prompt || 'Question à rédiger'}</NativeSelect.Option
							>{/each}
					</NativeSelect.Root>
				</div>
				{#if !frozen}<Button
						variant="outline"
						type="button"
						disabled={$formData.content.questions.length >= 200}
						onclick={addQuestion}><Plus data-icon="inline-start" />Ajouter une question</Button
					>{/if}
			</div>
			{#if previewQuestion}
				<section class="question-proof" id={formId + '-question-preview'} aria-label="Aperçu de la question">
					<div class="proof-meta">
						<span aria-live="polite" aria-atomic="true"
							>Question {previewIndex + 1} sur {$formData.content.questions.length}</span
						><span>{typeLabels[previewQuestion.type]} · 1 point</span>
					</div>
					<div class="proof-tools">
						<Button variant="outline" size="sm" type="button" onclick={() => editQuestion(previewQuestion.id)}>
							{frozen ? 'Consulter' : 'Modifier'}<span class="sr-only"> la question {previewIndex + 1}</span>
						</Button>
						{#if !frozen}
							<Button
								variant="ghost"
								size="icon"
								type="button"
								disabled={previewIndex === 0}
								aria-label={'Remonter la question ' + (previewIndex + 1)}
								onclick={() => moveQuestion(previewIndex, -1)}><ArrowUp /></Button
							>
							<Button
								variant="ghost"
								size="icon"
								type="button"
								disabled={previewIndex >= $formData.content.questions.length - 1}
								aria-label={'Descendre la question ' + (previewIndex + 1)}
								onclick={() => moveQuestion(previewIndex, 1)}><ArrowDown /></Button
							>
						{/if}
					</div>
					<h2><QuizCode text={previewQuestion.prompt || 'Question à rédiger'} /></h2>
					{#if previewQuestion.code}<QuizCode
							label={'Code de la question ' + (previewIndex + 1)}
							language={previewQuestion.codeLanguage}
							text={previewQuestion.code}
						/>{/if}
					<ul aria-label="Réponses proposées">
						{#each previewQuestion.options as option, index (option.id)}
							<li>
								<span><QuizCode text={option.text || 'Réponse ' + (index + 1) + ' à rédiger'} /></span>
								{#if previewQuestion.correctOptionIds.includes(option.id)}<strong
										><CircleCheck class="size-4" aria-hidden="true" />Bonne réponse</strong
									>{/if}
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
	</form>
</section>

<Sheet.Root bind:open={settingsOpen}
	><Sheet.Content class="quiz-edit-pane overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
		><Sheet.Header
			><Sheet.Title>Paramètres du quiz</Sheet.Title><Sheet.Description
				>{classLabel}. Les questions et les choix sont mélangés pour chaque étudiant.</Sheet.Description
			></Sheet.Header
		>
		<div class="settings-fields">
			{@render sheetFeedback()}
			<section class="settings-group">
				<h3>Épreuve</h3>
				<CorrectionField
					{form}
					name="content.title"
					id={`${formId}-title`}
					label="Titre du quiz"
					maxlength={200}
					disabled={frozen}
					required
					{formId}
				/>
				<Form.Field {form} name="content.durationSeconds"
					><Form.Control
						>{#snippet children({ props })}<Form.Label>Durée du quiz</Form.Label>
							<InputGroup.Root class="h-12">
								<InputGroup.Input
									{...props}
									form={formId}
									type="text"
									inputmode="text"
									class="min-h-11 text-center tabular-nums"
									value={durationInput}
									disabled={frozen}
									oninput={(event) => updateDuration(event.currentTarget.value)}
									onblur={() => {
										if (durationSeconds !== null) durationInput = formatDurationInput(durationSeconds);
									}}
								/>
								<InputGroup.Addon class="py-0"
									><Button
										type="button"
										variant="ghost"
										size="icon"
										aria-label="Retirer 30 secondes"
										disabled={frozen || (durationSeconds !== null && durationSeconds <= 30)}
										onclick={() => stepDuration(-1)}><Minus /></Button
									></InputGroup.Addon
								>
								<InputGroup.Addon align="inline-end" class="py-0"
									><Button
										type="button"
										variant="ghost"
										size="icon"
										aria-label="Ajouter 30 secondes"
										disabled={frozen || (durationSeconds !== null && durationSeconds >= 14400)}
										onclick={() => stepDuration(1)}><Plus /></Button
									></InputGroup.Addon
								>
							</InputGroup.Root>{/snippet}</Form.Control
					><Form.Description
						>De 0:30 à 240:00, par pas de 30 secondes. Fin commune, sauf prolongation individuelle.</Form.Description
					><Form.FieldErrors /></Form.Field
				>
			</section>
			<section class="settings-group">
				<h3>Rattachement au cours</h3>
				{#if context?.lessons.length}
					<Form.Field {form} name="lessonId"
						><Form.Control>
							{#snippet children({ props })}<Form.Label>Séance facultative</Form.Label>
								<NativeSelect.Root
									{...props}
									form={formId}
									value={$formData.lessonId ?? ''}
									disabled={frozen}
									onchange={(event) => ($formData.lessonId = event.currentTarget.value || null)}
								>
									{#each lessonOptions as option (option.value)}<NativeSelect.Option value={option.value}
											>{option.label}</NativeSelect.Option
										>{/each}
								</NativeSelect.Root>{/snippet}</Form.Control
						><Form.FieldErrors /></Form.Field
					>
				{/if}
				<Form.Field {form} name="lineId"
					><Form.Control
						>{#snippet children({ props })}<Form.Label>Ligne du barème</Form.Label><NativeSelect.Root
								{...props}
								form={formId}
								class="w-full"
								value={$formData.lineId ?? ''}
								disabled={frozen}
								onchange={(event) => changeLine(event.currentTarget.value)}
								><NativeSelect.Option value="">Choisir plus tard</NativeSelect.Option
								>{#each availableLines as option (option.id)}<NativeSelect.Option value={option.id}
										>{option.sectionTitle} · {option.label} / {option.maxPoints}</NativeSelect.Option
									>{/each}</NativeSelect.Root
							>{/snippet}</Form.Control
					><Form.Description
						>Pour ouvrir la salle, associez une ligne sur {$formData.content.questions.length} point{$formData.content
							.questions.length > 1
							? 's'
							: ''}.</Form.Description
					><Form.FieldErrors /></Form.Field
				>
				<Button
					variant="outline"
					href={resolve('/enseignant/modules/[moduleId]/bareme', {
						moduleId: snapshot.data.module.id
					})}>Gérer les lignes du barème</Button
				>
			</section>
		</div>
		{#if !frozen}<div class="pane-save">{@render saveButton()}</div>{/if}</Sheet.Content
	></Sheet.Root
>

<Sheet.Root bind:open={questionOpen}
	><Sheet.Content class="quiz-edit-pane overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
		><Sheet.Header
			><Sheet.Title>Question {questionIndex + 1}</Sheet.Title><Sheet.Description class="sr-only"
				>{typeLabels[question?.type ?? 'single']}</Sheet.Description
			></Sheet.Header
		>{#if question}<div class="question-fields space-y-5 px-4 pb-4">
				{@render sheetFeedback()}
				<Form.Field {form} name={`content.questions[${questionIndex}].type`}
					><Form.Control
						>{#snippet children({ props })}<Form.Label>Type de question</Form.Label><NativeSelect.Root
								{...props}
								form={formId}
								class="w-full"
								value={change?.type ?? question.type}
								disabled={frozen}
								onchange={(event) => updateQuestionType(question, event.currentTarget.value)}
								>{#each Object.entries(typeLabels) as [value, label] (value)}<NativeSelect.Option {value}
										>{label}</NativeSelect.Option
									>{/each}</NativeSelect.Root
							>{/snippet}</Form.Control
					><Form.FieldErrors /></Form.Field
				>
				<CorrectionField
					{form}
					name={`content.questions[${questionIndex}].prompt`}
					id={`${question.id}-prompt`}
					label="Énoncé"
					multiline
					required
					maxlength={10000}
					disabled={frozen}
					{formId}
				/>
				<Form.Fieldset {form} name={`content.questions[${questionIndex}].options`} class="space-y-4"
					><Form.Legend>Choix proposés</Form.Legend>{#each question.options as option, optionIndex (option.id)}<div
							class="flex min-w-0 items-end gap-2"
						>
							<div class="min-w-0 flex-1">
								<CorrectionField
									{form}
									name={`content.questions[${questionIndex}].options[${optionIndex}].text`}
									id={`${option.id}-text`}
									label={`Réponse ${optionIndex + 1}`}
									multiline
									required
									maxlength={10000}
									disabled={frozen}
									{formId}
								/>
							</div>
							{#if !frozen && question.type !== 'true_false'}<Button
									type="button"
									variant="ghost"
									size="icon"
									disabled={question.options.length <= 2}
									aria-label={`Retirer la réponse ${optionIndex + 1}`}
									onclick={() => {
										change = {
											title: `Retirer la réponse ${optionIndex + 1} ?`,
											description: `Ce choix et sa correction seront retirés de la question ${questionIndex + 1}.`,
											apply: () => removeOption(option.id)
										};
									}}><Trash /></Button
								>{/if}
						</div>{/each}<Form.FieldErrors />{#if !frozen && question.type !== 'true_false'}<Button
							type="button"
							variant="outline"
							disabled={question.options.length >= 12}
							onclick={() =>
								updateQuestion({
									...question,
									options: [...question.options, { id: crypto.randomUUID(), text: '' }]
								})}><Plus data-icon="inline-start" />Ajouter un choix</Button
						>{/if}</Form.Fieldset
				>
				<Form.Fieldset
					{form}
					name={`content.questions[${questionIndex}].correctOptionIds`}
					tabindex={-1}
					aria-invalid={$allErrors.some(
						(entry) => entry.path === `content.questions[${questionIndex}].correctOptionIds`
					) || undefined}
					aria-describedby={`${question.id}-correct-errors`}
					class="space-y-3"
					><Form.Legend>{question.type === 'multiple' ? 'Bonnes réponses' : 'Bonne réponse'}</Form.Legend
					>{#if question.type === 'multiple'}<Form.Description
							>Un point si l’étudiant coche toutes les bonnes réponses et aucune autre.</Form.Description
						>{/if}{#each question.options as option, index (option.id)}<Field.Field orientation="horizontal"
							>{#if question.type === 'multiple'}<Checkbox
									id={`${option.id}-correct`}
									aria-invalid={$allErrors.some(
										(entry) => entry.path === `content.questions[${questionIndex}].correctOptionIds`
									) || undefined}
									aria-describedby={`${question.id}-correct-errors`}
									form={formId}
									disabled={frozen}
									checked={question.correctOptionIds.includes(option.id)}
									onCheckedChange={(checked) =>
										updateQuestion(selectQuizCorrectOption(question, option.id, checked === true))}
								/>{:else}
								<input
									type="radio"
									name={`correct-${question.id}`}
									id={`${option.id}-correct`}
									form={formId}
									disabled={frozen}
									aria-describedby={`${question.id}-correct-errors`}
									checked={question.correctOptionIds.includes(option.id)}
									class="size-4 shrink-0 accent-primary"
									onchange={() => updateQuestion(selectQuizCorrectOption(question, option.id, true))}
								/>
							{/if}<Field.FieldLabel
								for={`${option.id}-correct`}
								class="min-h-11 min-w-0 items-center wrap-anywhere whitespace-pre-wrap"
								><QuizCode text={option.text || `Réponse ${index + 1}`} /></Field.FieldLabel
							></Field.Field
						>{/each}
					{#if !frozen && question.type !== 'multiple'}
						<Button
							type="button"
							variant="ghost"
							disabled={!question.correctOptionIds.length}
							onclick={() => {
								document.getElementById(question.correctOptionIds[0] + '-correct')?.focus();
								updateQuestion({ ...question, correctOptionIds: [] });
							}}>Effacer la sélection</Button
						>
					{/if}
					<Form.FieldErrors id={`${question.id}-correct-errors`} /></Form.Fieldset
				>
				<div class="source-fields space-y-4">
					<CorrectionField
						{form}
						name={`content.questions[${questionIndex}].code`}
						id={`${question.id}-code`}
						label="Extrait de code"
						required={false}
						description="Le code affiché ne s’exécute pas."
						multiline
						maxlength={20000}
						disabled={frozen}
						{formId}
					/><CorrectionField
						{form}
						name={`content.questions[${questionIndex}].codeLanguage`}
						id={`${question.id}-language`}
						label="Langage"
						required={false}
						description="Coloration disponible pour JavaScript, TypeScript, Svelte, HTML et Bash."
						maxlength={50}
						disabled={frozen}
						{formId}
					/>
				</div>
				{#if !frozen}<div class="flex flex-wrap gap-3">
						<Button
							type="button"
							variant="outline"
							disabled={$formData.content.questions.length <= 1}
							onclick={() => {
								change = {
									title: `Retirer la question ${questionIndex + 1} ?`,
									description:
										'La question, son code et ses réponses seront retirés du quiz. Le total diminuera d’un point.',
									apply: () => {
										const index = questionIndex;
										$formData.content.questions = $formData.content.questions.filter(
											(entry) => entry.id !== question.id
										);
										selectedQuestionId =
											$formData.content.questions[Math.min(index, $formData.content.questions.length - 1)].id;
										questionOpen = false;
									}
								};
							}}><Trash data-icon="inline-start" />Retirer la question</Button
						>
					</div>{/if}
			</div>
			{#if !frozen}<div class="pane-save">{@render saveButton()}</div>{/if}{/if}</Sheet.Content
	></Sheet.Root
>

{#if change}
	<AlertDialog.Root
		open
		onOpenChange={(open) => {
			if (!open) change = null;
		}}
	>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Title>{change.title}</AlertDialog.Title>
				<AlertDialog.Description>{change.description}</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>Annuler</AlertDialog.Cancel>
				<AlertDialog.Action
					variant="destructive"
					onclick={() => {
						change?.apply();
						change = null;
					}}>Confirmer</AlertDialog.Action
				>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}

<AlertDialog.Root bind:open={confirmOpen}
	><AlertDialog.Content
		><AlertDialog.Header
			><AlertDialog.Title
				>{confirmKind === 'reload' ? 'Recharger le quiz enregistré ?' : 'Quitter cet éditeur ?'}</AlertDialog.Title
			><AlertDialog.Description
				>{confirmKind === 'reload'
					? 'Vos saisies actuelles seront remplacées par la version enregistrée sur le serveur.'
					: pendingCommand
						? 'Un enregistrement reste non confirmé. Réessayez-le avant de partir pour connaître son résultat. Quitter abandonne les saisies affichées.'
						: 'Les modifications non enregistrées seront perdues.'}</AlertDialog.Description
			></AlertDialog.Header
		><AlertDialog.Footer
			><AlertDialog.Cancel>Continuer à modifier</AlertDialog.Cancel><AlertDialog.Action
				disabled={pending}
				onclick={confirmDiscard}
				>{confirmKind === 'reload'
					? 'Recharger la version enregistrée'
					: 'Quitter sans enregistrer'}</AlertDialog.Action
			></AlertDialog.Footer
		></AlertDialog.Content
	></AlertDialog.Root
>

{#snippet sheetFeedback()}
	<p class="text-sm">{@render saveStatus()}</p>
	{#if errorMessage}<Alert.Root variant="destructive" role="alert"
			><CircleAlert /><Alert.Title>Enregistrement à vérifier</Alert.Title><Alert.Description
				>{errorMessage}{#if conflict && quizId}<Button
						type="button"
						class="mt-3 mr-2"
						variant="outline"
						disabled={pending}
						onclick={compare}>Comparer les versions</Button
					><Button
						variant="outline"
						class="mt-3"
						onclick={() => {
							confirmKind = 'reload';
							confirmOpen = true;
						}}>Recharger la version enregistrée</Button
					>{/if}</Alert.Description
			></Alert.Root
		>{/if}
{/snippet}

<Dialog.Root bind:open={compareOpen}>
	<Dialog.Content class="max-h-[85dvh] overflow-y-auto">
		<Dialog.Header
			><Dialog.Title>Comparer les versions du quiz</Dialog.Title>
			<Dialog.Description
				>{comparison?.archived
					? 'Ce quiz a été archivé. Votre saisie reste disponible dans l’éditeur.'
					: comparison && comparison.revision <= revision
						? 'Le contenu enregistré est identique à la version de départ. Le contexte du quiz doit être vérifié avant de reprendre.'
						: 'Les modifications compatibles sont réunies. Choisissez la valeur à conserver lorsque les deux versions diffèrent.'}</Dialog.Description
			>
		</Dialog.Header>
		{#if comparison && !comparison.archived && comparison.revision > revision}
			{#each differences as diff (diff.key)}
				<fieldset class="min-w-0 space-y-2 border-b pb-3">
					<legend class="font-medium wrap-anywhere">{fieldTitle(diff.path)}</legend>
					<details>
						<summary class="min-h-11 cursor-pointer content-center">Version de départ</summary>
						<p class="wrap-anywhere whitespace-pre-wrap">{displayValue(diff.base, diff.path)}</p>
					</details>
					{#each ['local', 'saved'] as which (which)}<label class="flex min-h-11 items-start gap-2"
							><input
								type="radio"
								name={diff.key}
								checked={choices[diff.key] === which}
								onchange={() => (choices[diff.key] = which as CourseEditChoice)}
							/><span
								><strong>{which === 'local' ? 'Ma saisie' : 'Version enregistrée'}</strong><span
									class="block wrap-anywhere whitespace-pre-wrap"
									>{displayValue(which === 'local' ? diff.local : diff.saved, diff.path)}</span
								></span
							></label
						>{/each}
				</fieldset>
			{:else}<p>Les deux versions sont compatibles.</p>{/each}
		{/if}
		<Dialog.Footer
			><Button variant="outline" onclick={() => (compareOpen = false)}>Retour à ma saisie</Button
			>{#if comparison && !comparison.archived && comparison.revision > revision}<Button
					disabled={differences.some((entry) => !choices[entry.key])}
					onclick={merge}>Appliquer mes choix</Button
				>{/if}</Dialog.Footer
		>
	</Dialog.Content>
</Dialog.Root>

<style>
	.source-fields :global(textarea) {
		font-family: var(--font-mono);
		line-height: 1.5;
		tab-size: 4;
	}
	.question-proof li + li {
		border-top: 1px solid var(--border);
	}
	.pane-save {
		display: grid;
		padding: 0.75rem 1rem max(1rem, env(safe-area-inset-bottom));
		margin-top: auto;
	}
	.pane-save :global(button) {
		min-height: 2.75rem;
	}
	@media (min-height: 40rem) {
		:global(.quiz-edit-pane:has(.pane-save)) {
			overflow-y: hidden;
		}
		:is(.settings-fields, .question-fields):has(+ .pane-save) {
			min-height: 0;
			overflow-y: auto;
			overscroll-behavior: contain;
			padding-block: 0.3rem;
		}
	}

	.settings-fields {
		display: grid;
		gap: 1rem;
		padding: 0 1.25rem;
	}
	.settings-group {
		display: grid;
		gap: 0.9rem;
	}
	.settings-group h3 {
		font-size: 0.92rem;
		font-weight: 650;
	}

	.quiz-composer {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		max-width: 90rem;
		margin: auto;
	}
	.composer-head {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.45rem;
		justify-items: start;
	}
	.composer-head > div {
		width: 100%;
	}
	.composer-status {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.55rem 0.9rem;
		padding-bottom: 0.75rem;
		border-bottom: 1px solid var(--border);
		font-size: 0.875rem;
	}
	.questions-spread {
		display: grid;
		grid-template-columns: clamp(13rem, 23vw, 21rem) minmax(0, 1fr);
		align-items: start;
		gap: clamp(1.25rem, 2vw, 2.25rem);
	}
	.question-index,
	.question-proof {
		min-width: 0;
	}
	.question-index {
		display: grid;
		gap: 1rem;
		justify-items: start;
	}
	.question-index h2 {
		font-weight: 650;
	}
	.question-list {
		width: 100%;
		max-height: min(65vh, 44rem);
		overflow: auto;
	}
	.question-list li {
		margin-block-end: 0.2rem;
	}
	.question-link {
		border-radius: var(--radius);
		display: grid;
		grid-template-columns: 1.6rem minmax(0, 1fr);
		align-items: baseline;
		gap: 0.5rem;
		text-align: start;
		padding: 0.75rem 0.45rem;
		min-height: 44px;
		width: 100%;
		color: var(--muted-foreground);
	}
	.question-link strong {
		font-weight: 500;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.question-link span {
		font-variant-numeric: tabular-nums;
	}
	.question-link[aria-pressed='true'] {
		color: var(--accent-foreground);
		background: var(--accent);
	}
	.question-link[aria-pressed='true'] strong {
		font-weight: 650;
	}
	.question-link:hover {
		background: var(--muted);
	}
	.question-link:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: -3px;
	}
	.question-picker {
		display: none;
	}
	.question-proof {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		gap: 1rem;
		padding-top: 0.4rem;
	}
	.proof-meta,
	.proof-tools,
	.question-proof li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.3rem 1rem;
	}
	.proof-meta {
		font-size: 0.875rem;
		color: var(--muted-foreground);
		font-variant-numeric: tabular-nums;
	}
	.question-proof h2 {
		font: 600 1.8rem/1.2 var(--font-reading);
		letter-spacing: -0.02em;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.question-proof li {
		padding: 0.75rem 0;
		min-height: 44px;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.question-proof li strong {
		font-size: 0.78rem;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		color: var(--quiz-correct);
		font-weight: 650;
	}
	.proof-tools {
		justify-content: flex-start;
		align-items: center;
		gap: 0.4rem;
	}
	@media (min-width: 50.01rem) {
		.question-index {
			padding-right: 0.5rem;
		}
		.question-proof {
			padding-top: 0;
		}
	}
	@media (max-width: 50rem) {
		.questions-spread {
			grid-template-columns: minmax(0, 1fr);
			gap: 1rem;
		}
		.question-index {
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: end;
			gap: 0.7rem;
		}
		.question-picker {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			gap: 0.35rem;
			width: 100%;
			min-width: 0;
		}
		.question-list,
		.question-index h2 {
			display: none;
		}
	}
	@media (max-width: 34rem) {
		.question-index :global(button),
		.proof-tools :global(button:first-child) {
			width: 100%;
		}
		.proof-tools {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto auto;
		}
		.question-proof h2 {
			font-size: 1.45rem;
		}
		.question-proof {
			gap: 0.65rem;
		}
		.quiz-composer {
			gap: 0.85rem;
		}
		.question-index {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
