<script lang="ts">
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { tick, untrack } from 'svelte';
	import { goto, beforeNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import {
		quizArchiveSchema,
		quizArchiveReceiptSchema,
		type QuizArchive,
		type QuizDraft
	} from '#lib/domain/quiz-content.js';
	import { quizRoomOpenSchema, quizTeacherProjectionSchema } from '#lib/domain/quiz-session.js';
	import type { QuizWorkspaceData } from '#lib/quizzes/teacher-data.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { formatDurationSeconds } from '#lib/teaching/duration.js';
	import QuizDraftEditor from './QuizDraftEditor.svelte';
	import QuizLineBinding from './QuizLineBinding.svelte';
	import ModulePageNavigation from '#lib/components/teaching/ModulePageNavigation.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import ChartColumnIcon from '@lucide/svelte/icons/chart-column';
	import LibraryIcon from '@lucide/svelte/icons/library';
	import ListChecksIcon from '@lucide/svelte/icons/list-checks';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Play from '@lucide/svelte/icons/play';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';

	let { data }: { data: QuizWorkspaceData } = $props();
	const roomForm = superForm(
		defaults(
			{
				id: '00000000-0000-4000-8000-000000000000',
				quizId: '00000000-0000-4000-8000-000000000000',
				expectedQuizRevision: 1
			},
			zod4Client(quizRoomOpenSchema)
		),
		{
			id: 'quiz-room-opening',
			dataType: 'json',
			validators: zod4Client(quizRoomOpenSchema),
			applyAction: 'never',
			invalidateAll: false,
			resetForm: false,
			taintedMessage: false
		}
	);
	const roomTransport = createFormActionTransport(roomForm);
	const archiveForm = superForm(
		defaults(
			{
				id: '',
				moduleId: '',
				contextId: '',
				requestId: '',
				expectedRevision: 1,
				expectedContextRevision: 1,
				archived: true
			},
			zod4Client(quizArchiveSchema)
		),
		{
			id: 'quiz-archive',
			dataType: 'json',
			validators: zod4Client(quizArchiveSchema),
			applyAction: 'never',
			invalidateAll: false,
			resetForm: false,
			taintedMessage: false
		}
	);
	const archiveTransport = createFormActionTransport(archiveForm);
	let quizzes = $state.raw(untrack(() => data.quizzes));
	let contextId = $state(untrack(() => data.selectedContextId));
	let editing = $state(
		untrack(() => !!data.selectedContextId && (!!data.create || !!data.copyContent || !!data.editId))
	);
	let binding = $state.raw<QuizDraft | null>(
		untrack(
			() =>
				data.quizzes.find(
					(entry) => entry.id === data.bindingId && !entry.lineId && !entry.archived && entry.contextId === contextId
				) ?? null
		)
	);
	let launch = $state.raw<QuizDraft | null>(
		untrack(
			() =>
				data.quizzes.find(
					(entry) =>
						entry.id === data.openId &&
						!!entry.lineId &&
						!entry.needsReview &&
						!entry.archived &&
						entry.contextId === contextId
				) ?? null
		)
	);
	let copying = $state(untrack(() => !!data.copyContent));
	let initialDraft = $state.raw<QuizDraft | null>(
		untrack(() => data.quizzes.find((entry) => entry.id === data.editId) ?? null)
	);
	let editorKey = $state('');
	let pending = $state(false);
	let opening = $state.raw<{ id: string; quizId: string; expectedQuizRevision: number } | null>(null);
	let archiveCommand = $state.raw<QuizArchive | null>(null);
	let archiveConflict = $state(false);
	let archiveChanged = $state('');
	let launchTrigger: HTMLElement | null = null;
	let contextRevisions = $state<Record<string, number>>({});
	const decisionPending = $derived(pending || !!opening || !!archiveCommand);
	let errorMessage = $state('');
	let allowNavigation = false;
	const currentContexts = $derived(
		data.module.contexts.filter((entry) =>
			data.rubric.contexts.some((label) => label.id === entry.id && label.academicYear === data.academicYear)
		)
	);
	const context = $derived(currentContexts.find((entry) => entry.id === contextId));
	const contextLabel = $derived(data.rubric.contexts.find((entry) => entry.id === context?.id));
	const returnSection = $derived(
		['information', 'preparation', 'resources', 'planning'].includes(page.url.searchParams.get('section') ?? '')
			? page.url.searchParams.get('section')
			: null
	);
	const visibleQuizzes = $derived(quizzes.filter((quiz) => quiz.contextId === context?.id));
	const canCreate = $derived(!!context && !data.module.paused);
	const edit = (draft: QuizDraft | null) => {
		initialDraft = draft;
		copying = false;
		editorKey = draft?.id ?? crypto.randomUUID();
		editing = true;
	};
	const editorLocation = (quizId: string | null) => {
		const url = new URL(page.url.href);
		url.searchParams.delete('creer');
		url.searchParams.delete('dupliquer');
		url.searchParams.delete('notation');
		url.searchParams.delete('ouvrir');
		if (quizId) url.searchParams.set('quiz', quizId);
		else url.searchParams.delete('quiz');
		replaceState(
			(resolve('/enseignant/modules/[moduleId]/quiz', { moduleId: data.module.id }) +
				url.search +
				url.hash) as ResolvedPathname,
			page.state
		);
	};
	const saved = (draft: QuizDraft) => {
		quizzes = quizzes.some((entry) => entry.id === draft.id)
			? quizzes.map((entry) => (entry.id === draft.id ? draft : entry))
			: [...quizzes, draft];
		if (editing) {
			initialDraft = draft;
			if (page.url.searchParams.get('quiz') !== draft.id) editorLocation(draft.id);
		}
	};
	const changeArchive = async (quiz: QuizDraft, trigger: HTMLElement) => {
		if (pending || opening || !contextLabel || archiveConflict || (archiveCommand && archiveCommand.id !== quiz.id))
			return;
		const hadFocus = document.activeElement === trigger;
		archiveCommand ??= {
			id: quiz.id,
			moduleId: quiz.moduleId,
			contextId: quiz.contextId,
			requestId: crypto.randomUUID(),
			expectedRevision: quiz.revision,
			expectedContextRevision: contextRevisions[quiz.contextId] ?? contextLabel.expectedRevision,
			archived: !quiz.archived
		};
		const command = archiveCommand;
		errorMessage = '';
		pending = true;
		try {
			const receipt = await archiveTransport.submit(
				resolve('/enseignant/modules/[moduleId]/quiz', { moduleId: data.module.id }) + '?/setArchive',
				command,
				(value) => {
					const result = quizArchiveReceiptSchema.parse(value);
					if (
						result.requestId !== command.requestId ||
						result.quizId !== quiz.id ||
						result.archived !== command.archived ||
						result.contextRevision !== command.expectedContextRevision + 1
					)
						throw new Error('Unexpected archive decision.');
					return result;
				}
			);
			saved({ ...quiz, archived: receipt.archived });
			contextRevisions[quiz.contextId] = receipt.contextRevision;
			archiveCommand = null;
			archiveChanged = quiz.id;
		} catch (cause) {
			errorMessage = cause instanceof Error ? cause.message : 'Décision à confirmer. Réessayez depuis la liste.';
			if (
				cause instanceof TeachingRequestError &&
				cause.decodedServerError &&
				cause.status >= 400 &&
				cause.status < 500
			) {
				archiveConflict = cause.status === 409;
				archiveCommand = null;
			}
		} finally {
			pending = false;
			await tick();
			if (hadFocus && document.activeElement === document.body && trigger.isConnected) trigger.focus();
		}
	};
	const openRoom = async (quiz: QuizDraft) => {
		if (pending || archiveCommand || quiz.archived || (opening && opening.quizId !== quiz.id)) return;
		opening ??= { id: crypto.randomUUID(), quizId: quiz.id, expectedQuizRevision: quiz.revision };
		const command = opening;
		pending = true;
		errorMessage = '';
		try {
			const view = await roomTransport.submit(
				resolve('/enseignant/modules/[moduleId]/quiz', { moduleId: data.module.id }) + '?/openRoom',
				command,
				(payload) => {
					const result = quizTeacherProjectionSchema.parse(payload);
					if (result.id !== command.id) throw new Error('Unexpected room.');
					return result;
				}
			);
			opening = null;
			allowNavigation = true;
			await goto(resolve('/enseignant/quiz/[runId]', { runId: view.id }));
		} catch (cause) {
			allowNavigation = false;
			errorMessage =
				cause instanceof Error ? cause.message : 'Ouverture non confirmée. Réessayez pour retrouver la même salle.';
			if (
				cause instanceof TeachingRequestError &&
				cause.decodedServerError &&
				cause.status >= 400 &&
				cause.status < 500
			)
				opening = null;
		} finally {
			pending = false;
		}
	};
	beforeNavigate((navigation) => {
		if (!allowNavigation && decisionPending) navigation.cancel();
	});
</script>

<form
	hidden
	method="POST"
	use:roomTransport.enhance
	onsubmit={roomTransport.handleSubmit((event) => event.preventDefault())}
></form>
<form
	hidden
	method="POST"
	use:archiveTransport.enhance
	onsubmit={archiveTransport.handleSubmit((event) => event.preventDefault())}
></form>

{#if editing}
	{#key editorKey}<QuizDraftEditor
			data={{ ...data, quizzes, copyContent: copying ? data.copyContent : null }}
			initial={initialDraft}
			{contextId}
			frozen={!!initialDraft && (initialDraft.archived || data.runs.some((run) => run.quizId === initialDraft?.id))}
			onSaved={saved}
			onClose={() => {
				editing = false;
				editorLocation(null);
			}}
		/>{/key}
{:else}
	<section class="page-sections">
		<ModulePageNavigation
			moduleId={data.module.id}
			moduleTitle={data.module.title}
			currentPage="quiz"
			classId={context?.classId}
			contextId={context?.id}
			academicYear={contextLabel?.academicYear}
			{returnSection}
			disabled={decisionPending}
		>
			<div class="flex flex-wrap items-start justify-between gap-4">
				<div class="flex flex-col gap-2">
					<h1 class="page-title">Quiz</h1>
					<p class="text-sm text-muted-foreground">
						{data.module.title}
					</p>
				</div>
				{#if visibleQuizzes.length}<Button disabled={!canCreate || decisionPending} onclick={() => edit(null)}
						><Plus data-icon="inline-start" />Créer un quiz</Button
					>{/if}
			</div>
		</ModulePageNavigation>
		<div class="course-quiz-spread">
			<aside class="course-quiz-context" aria-label="Contexte des quiz">
				<h2>Quiz du cours</h2>
				{#if currentContexts.length > 1}
					<Field.Field class="max-w-sm">
						<Field.FieldLabel for="quiz-context">Classe</Field.FieldLabel>
						<NativeSelect.Root id="quiz-context" class="w-full" bind:value={contextId} disabled={decisionPending}>
							{#each currentContexts as entry (entry.id)}
								{@const label = data.rubric.contexts.find((item) => item.id === entry.id)}
								<NativeSelect.Option value={entry.id}>{label?.className ?? 'Classe'}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					</Field.Field>
				{:else if contextLabel}
					<div class="flex min-w-0 flex-col gap-2">
						<p class="text-sm font-medium">Classe</p>
						<output aria-label="Classe associée" class="font-medium wrap-anywhere">{contextLabel.className}</output>
					</div>
				{/if}

				<a
					class="text-sm font-medium text-primary underline-offset-4 hover:underline"
					href={resolve('/enseignant/quiz')}>Toute la bibliothèque</a
				>
			</aside>
			<div class="course-quiz-list">
				{#if errorMessage && !launch}<Alert.Root variant="destructive" role="alert"
						><CircleAlert /><Alert.Title>Quiz à vérifier</Alert.Title><Alert.Description
							>{errorMessage}{#if archiveConflict}<Button
									variant="outline"
									size="sm"
									onclick={() => window.location.reload()}>Actualiser la bibliothèque</Button
								>{/if}</Alert.Description
						></Alert.Root
					>{/if}
				{#if !context}<Empty.Root variant="surface"
						><Empty.Header
							><Empty.Media variant="icon"><LibraryIcon /></Empty.Media><Empty.Title
								>Associez une classe au cours</Empty.Title
							><Empty.Description>Choisissez la classe pour laquelle vous préparez les quiz.</Empty.Description
							></Empty.Header
						><Empty.Content
							><Button href={resolve('/enseignant/modules/[moduleId]', { moduleId: data.module.id })}
								>Ouvrir le cours</Button
							></Empty.Content
						></Empty.Root
					>
				{:else if !visibleQuizzes.length}<Empty.Root variant="surface"
						><Empty.Header
							><Empty.Media variant="icon"><ListChecksIcon /></Empty.Media><Empty.Title
								>Préparer le premier quiz</Empty.Title
							><Empty.Description>La notation peut être choisie après la rédaction des questions.</Empty.Description
							></Empty.Header
						><Empty.Content
							><Button disabled={!canCreate || decisionPending} onclick={() => edit(null)}
								><Plus data-icon="inline-start" />Créer le premier quiz</Button
							></Empty.Content
						></Empty.Root
					>
				{:else}
					<div class="quiz-library">
						<Table.Root
							><Table.Caption class="sr-only">Quiz de {contextLabel?.className}</Table.Caption><Table.Header
								><Table.Row
									><Table.Head>Quiz</Table.Head><Table.Head class="hidden text-right lg:table-cell"
										>Questions</Table.Head
									><Table.Head class="hidden text-right lg:table-cell">Durée</Table.Head><Table.Head
										class="hidden lg:table-cell">État</Table.Head
									><Table.Head>Actions</Table.Head></Table.Row
								></Table.Header
							><Table.Body
								>{#each visibleQuizzes as quiz (quiz.id)}{@const runs = data.runs.filter(
										(run) => run.quizId === quiz.id
									)}{@const current = runs.find((run) => run.status !== 'closed') ?? runs[0]}{@const hasFollowUp =
										current?.status === 'closed' && current.canOpenFollowUp && !quiz.archived}{@const lesson =
										context.lessons.find((entry) => entry.id === quiz.lessonId)}{@const durationLabel =
										formatDurationSeconds(quiz.content.durationSeconds)}{@const readOnly =
										quiz.archived || runs.length > 0}{@const statusLabel = quiz.archived
										? 'Archivé'
										: quiz.needsReview
											? 'À vérifier'
											: current?.status === 'running'
												? 'En cours'
												: current?.status === 'lobby'
													? 'Salle ouverte'
													: current
														? 'Clôturé'
														: quiz.lineId
															? 'Prêt à lancer'
															: 'En bibliothèque'}<Table.Row id={`quiz-${quiz.id}`} tabindex={-1}
										><Table.Cell class="max-w-40 wrap-anywhere whitespace-normal md:max-w-80"
											><p class="font-medium break-words">{quiz.content.title}</p>
											<p class="mt-1 text-xs text-muted-foreground">
												{lesson?.title ?? (quiz.lineId ? 'Notation associée' : 'Notation à préparer')}
											</p>
											{#if archiveChanged === quiz.id}<p role="status" class="mt-2 text-sm">
													Republiez le cours pour actualiser le barème étudiant.
												</p>{/if}
											<div class="mt-2 flex flex-wrap items-center gap-2 lg:hidden">
												<p class="text-xs text-muted-foreground tabular-nums">
													{quiz.content.questions.length} question{quiz.content.questions.length > 1 ? 's' : ''} · {durationLabel}
												</p>
												<Badge variant={quiz.needsReview ? 'outline' : 'secondary'}>{statusLabel}</Badge>
											</div></Table.Cell
										><Table.Cell class="hidden text-right tabular-nums lg:table-cell"
											>{quiz.content.questions.length}</Table.Cell
										><Table.Cell class="hidden text-right tabular-nums lg:table-cell">{durationLabel}</Table.Cell
										><Table.Cell class="hidden lg:table-cell"
											><Badge variant={quiz.needsReview ? 'outline' : 'secondary'}>{statusLabel}</Badge></Table.Cell
										><Table.Cell class="w-[45%] lg:w-px"
											><div class="quiz-actions grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-2">
												<Tooltip.Root>
													<Tooltip.Trigger>
														{#snippet child({ props })}
															<Button
																{...props}
																variant="outline"
																size="icon-sm"
																disabled={decisionPending}
																aria-label={`${readOnly ? 'Consulter' : 'Modifier'} ${quiz.content.title}`}
																onclick={() => edit(quiz)}
															>
																{#if readOnly}<EyeIcon aria-hidden="true" />{:else}<PencilIcon
																		aria-hidden="true"
																	/>{/if}
															</Button>
														{/snippet}
													</Tooltip.Trigger>
													<Tooltip.Content role="tooltip" sideOffset={8}
														>{readOnly ? 'Consulter' : 'Modifier'}</Tooltip.Content
													>
												</Tooltip.Root>
												<Button
													variant="ghost"
													size="sm"
													class="w-full px-1 wrap-anywhere sm:px-2"
													onclick={(event) => changeArchive(quiz, event.currentTarget)}
													disabled={pending ||
														!!opening ||
														archiveConflict ||
														(!!archiveCommand && archiveCommand.id !== quiz.id) ||
														(!!current && current.status !== 'closed') ||
														!!data.module.paused}
													>{archiveCommand?.id === quiz.id
														? quiz.archived
															? 'Réessayer la restauration'
															: 'Réessayer l’archivage'
														: quiz.archived
															? 'Restaurer'
															: 'Archiver'}<span class="sr-only"> {quiz.content.title}</span></Button
												>
												{#if hasFollowUp}
													<div class="quiz-results-shortcut">
														<Tooltip.Root
															><Tooltip.Trigger
																>{#snippet child({ props })}<Button
																		{...props}
																		variant="outline"
																		size="icon-sm"
																		aria-label={`Voir les résultats de ${quiz.content.title}`}
																		href={resolve('/enseignant/quiz/[runId]', { runId: current.id })}
																		><ChartColumnIcon aria-hidden="true" /></Button
																	>{/snippet}</Tooltip.Trigger
															><Tooltip.Content>Voir les résultats</Tooltip.Content></Tooltip.Root
														>
													</div>
												{/if}
												{#if current || !quiz.archived}
													<div class="quiz-room-action">
														{#if hasFollowUp}<Button
																size="sm"
																class="w-full wrap-anywhere"
																href={`${resolve('/enseignant/quiz/[runId]', { runId: current.id })}?nouvelle-salle=1` as ResolvedPathname}
																disabled={decisionPending || quiz.needsReview || !quiz.lineId || !!data.module.paused}
																><Play data-icon="inline-start" />Ouvrir une salle</Button
															>
														{:else if current}<Button
																size="sm"
																class="w-full wrap-anywhere"
																variant={current.status === 'closed' ? 'outline' : 'default'}
																href={resolve('/enseignant/quiz/[runId]', { runId: current.id })}
																>{current.status === 'closed' ? 'Voir les résultats' : 'Piloter la salle'}</Button
															>{:else if !quiz.lineId}<Button
																size="sm"
																class="w-full"
																variant="outline"
																disabled={decisionPending || !!data.module.paused}
																onclick={() => (binding = quiz)}>Préparer la notation</Button
															>
														{:else}<Button
																size="sm"
																class="w-full wrap-anywhere"
																disabled={pending ||
																	!!archiveCommand ||
																	(opening?.quizId !== quiz.id && !!opening) ||
																	quiz.needsReview ||
																	!quiz.lineId ||
																	!!data.module.paused}
																onclick={(event) => {
																	launchTrigger = event.currentTarget;
																	launch = quiz;
																	errorMessage = '';
																}}
															>
																<Play data-icon="inline-start" aria-hidden="true" />Ouvrir une salle
															</Button>{/if}
													</div>
												{/if}
											</div></Table.Cell
										></Table.Row
									>{/each}</Table.Body
							></Table.Root
						>
					</div>
				{/if}
			</div>
		</div>
	</section>
	{#if binding}<QuizLineBinding {data} quiz={binding} onclose={() => (binding = null)} />{/if}
{/if}

{#if launch}
	<AlertDialog.Root
		open
		onOpenChange={(value) => {
			if (!value && !pending && !opening) {
				launch = null;
				errorMessage = '';
				if (!launchTrigger) editorLocation(null);
			}
		}}
	>
		<AlertDialog.Content
			onEscapeKeydown={(event) => {
				if (pending || opening) event.preventDefault();
			}}
			onCloseAutoFocus={(event) => {
				event.preventDefault();
				(launchTrigger ?? document.getElementById('quiz-' + data.openId))?.focus();
			}}
		>
			<AlertDialog.Header>
				<AlertDialog.Title>Ouvrir la salle de « {launch.content.title} » ?</AlertDialog.Title>
				<AlertDialog.Description
					>À l’ouverture, les questions sont figées pour {contextLabel?.className}. Distribuez les codes individuels,
					puis démarrez après l’appel.</AlertDialog.Description
				>
			</AlertDialog.Header>
			{#if errorMessage}<p role="alert" class="text-sm text-destructive">
					{errorMessage}{#if opening}
						Réessayez pour retrouver la même salle.{/if}
				</p>{/if}
			<AlertDialog.Footer
				><AlertDialog.Cancel disabled={pending || !!opening}>Annuler</AlertDialog.Cancel><Button
					disabled={pending}
					onclick={() => launch && openRoom(launch)}
					>{pending ? 'Ouverture…' : opening ? 'Réessayer l’ouverture' : 'Ouvrir la salle'}</Button
				></AlertDialog.Footer
			>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}

<style>
	.course-quiz-spread {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
	}
	.course-quiz-context {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		min-width: 0;
	}
	.course-quiz-context h2 {
		font-weight: 655;
	}
	.course-quiz-context > a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}
	.course-quiz-list {
		min-width: 0;
		display: grid;
		gap: 1rem;
	}
	.quiz-library {
		min-width: 0;
	}
	.quiz-library :global(thead) {
		background: var(--muted);
	}
	@media (max-width: 72rem) {
		.course-quiz-context h2 {
			display: none;
		}
		.course-quiz-context a {
			margin-inline-start: auto;
		}
		.course-quiz-context > div {
			flex-direction: row;
			align-items: baseline;
		}
	}

	.quiz-room-action {
		grid-column: 1 / -1;
	}

	.quiz-actions:has(.quiz-results-shortcut) .quiz-room-action {
		grid-column: 2;
	}

	@media (width < 40rem) {
		.quiz-actions :global(button),
		.quiz-actions :global(a) {
			min-height: 2.75rem;
		}
		.quiz-library :global(thead) {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		.quiz-library :global(tbody tr) {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			padding-block: 0.75rem;
			gap: 0.75rem;
		}
		.quiz-library :global(tbody td) {
			width: 100%;
			max-width: none;
			padding: 0;
		}
		.quiz-actions {
			grid-template-columns: 2.75rem minmax(0, 1fr) minmax(0, 1.7fr);
		}
		.quiz-actions:not(:has(.quiz-results-shortcut)) .quiz-room-action {
			grid-column: 3;
		}
		.quiz-actions:has(.quiz-results-shortcut) .quiz-room-action {
			grid-column: 1/-1;
		}
	}
	@media (width < 23rem) {
		.quiz-actions {
			grid-template-columns: 2.75rem minmax(0, 1fr);
		}
		.quiz-actions:not(:has(.quiz-results-shortcut)) .quiz-room-action {
			grid-column: 1/-1;
		}
		.quiz-actions:has(.quiz-results-shortcut) .quiz-room-action {
			grid-column: 2;
		}
	}
	@media (width >= 64rem) {
		.quiz-actions {
			grid-template-columns: 2.75rem 6rem minmax(10rem, 1fr);
		}

		.quiz-room-action {
			grid-area: 1 / 3;
		}

		.quiz-library:has(.quiz-results-shortcut) .quiz-actions {
			grid-template-columns: 2.75rem 6rem 2.75rem minmax(10rem, 1fr);
		}

		.quiz-results-shortcut {
			grid-area: 1 / 3;
		}

		.quiz-library:has(.quiz-results-shortcut) .quiz-room-action {
			grid-area: 1 / 4;
		}
	}
</style>
