<script lang="ts">
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import { isQuizSocketHeartbeat, startQuizSocketHeartbeat } from '#lib/quizzes/socket-heartbeat.js';
	import QuizCode from '#lib/components/quizzes/QuizCode.svelte';
	import { flushSync, onMount, tick } from 'svelte';
	import { SvelteSet, SvelteURL } from 'svelte/reactivity';
	import type { ResolvedPathname } from '$app/types';
	import { resolve } from '$app/paths';
	import { z } from 'zod';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import PrivacyNotice from '#lib/components/legal/PrivacyNotice.svelte';
	import { focusFirstInvalidField } from '#lib/client/form-feedback.js';
	import { studentRosterMarker } from '#lib/domain/roster-import.js';
	import { formatDurationSeconds } from '#lib/teaching/duration.js';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import ExpandIcon from '@lucide/svelte/icons/expand';
	import ListIcon from '@lucide/svelte/icons/list';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { quizAccessCodeSchema, formatQuizAccessCode } from '#lib/domain/quiz-admission.js';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import QuizPersonalReview from './QuizPersonalReview.svelte';
	import {
		canReportQuizIncident,
		type QuizParticipantProjection,
		type QuizSessionCommand,
		type QuizSessionReview
	} from '#lib/domain/quiz-session.js';
	import {
		createQuizAnswerDraft,
		joinQuizRoom,
		prepareQuizAnswerSave,
		quizAnswersAreSaved,
		readQuizRoom,
		readQuizSocketMessage,
		reconcileQuizAnswers,
		remainingQuizSeconds,
		setQuizAnswer,
		type QuizAnswerDraft,
		type StudentQuizRoom
	} from '#lib/quizzes/student-client.js';

	let { contextId, runId }: { contextId: string; runId: string } = $props();
	const endpoint = $derived(`/api/quizzes/${contextId}/rooms/${runId}`);
	let room = $state.raw<StudentQuizRoom | null>(null);
	let view = $state.raw<QuizParticipantProjection | null>(null);
	let draft = $state.raw<QuizAnswerDraft | null>(null);
	let review = $state.raw<QuizSessionReview | null>(null);
	const joinSchema = z.strictObject({
		code: quizAccessCodeSchema
	});
	const joinForm = superForm(defaults({ code: '' }, zod4Client(joinSchema)), {
		SPA: true,
		validators: zod4Client(joinSchema),
		applyAction: 'never',
		invalidateAll: false,
		resetForm: false,
		taintedMessage: false,
		validationMethod: 'submit-only'
	});
	const { form: joinData, errors: joinErrors } = joinForm;
	let loading = $state(true);
	let joining = $state(false);
	let problem = $state('');
	let participationErased = $state(false);
	let protocolProblem = $state('');
	const displayedProblem = $derived(problem || protocolProblem);
	let connected = $state(false);
	let elsewhere = $state(false);
	let releaseTab: (() => void) | null = null;
	let requestingTab = false;
	let locksUnavailable = false;
	let participantId: string | null = null;
	let connecting = $state(false);
	let fullscreen = $state(false);
	let fullscreenSupported = $state(false);
	let questionIndex = $state(0);
	let overviewOpen = $state(false);
	let summaryOpen = $state(false);
	let summaryVisited = $state(false);
	let confirmSubmit = $state(false);
	let submitDialog = $state<HTMLDivElement | null>(null);
	let submitting = $state(false);
	let now = $state(0);
	let receivedAt = $state(0);
	let socket: WebSocket | null = null;
	let retry: ReturnType<typeof setTimeout> | undefined;
	let reconnectAttempt = 0;
	let disposed = false;
	let reviewRequested = $state(false);
	let lastFocusReport = -Infinity;
	let reportedFullscreenExit = false;
	let lastAnswerSent: string | null = null;
	let pendingSubmit: Extract<QuizSessionCommand, { type: 'submit' }> | null = null;
	const incidentRequests = new SvelteSet<string>();
	const question = $derived(view?.questions[questionIndex]);
	const remaining = $derived(
		view ? remainingQuizSeconds(view.participant.deadlineAt, view.serverNow, receivedAt, now) : null
	);
	const active = $derived(!elsewhere && view?.status === 'running' && view.participant.status === 'active');
	const monitored = $derived(view !== null && canReportQuizIncident(view.status, view.participant.status));
	const canAnswer = $derived(active && remaining !== 0 && !submitting && !draft?.conflict);
	const saved = $derived(!protocolProblem && draft !== null && quizAnswersAreSaved(draft));
	const hasSelection = $derived(
		draft?.answers.some((answer) => answer.questionId === question?.id && answer.optionIds.length)
	);
	const answeredCount = $derived(draft?.answers.filter((answer) => answer.optionIds.length).length ?? 0);
	const unansweredQuestions = $derived(
		view?.questions.flatMap((item, index) =>
			draft?.answers.some((answer) => answer.questionId === item.id && answer.optionIds.length)
				? []
				: [{ id: item.id, index }]
		) ?? []
	);
	const timerText = $derived(formatDurationSeconds(remaining));
	const participantStatus = $derived(view?.participant.status);
	const lifecycle = $derived(
		view?.status === 'closed' ? 'closed' : active && remaining === 0 ? 'expired' : (participantStatus ?? null)
	);
	const lifecycleTitle = $derived(
		lifecycle === 'expired'
			? 'Le temps est écoulé'
			: lifecycle === 'interrupted'
				? 'Votre quiz a été arrêté'
				: lifecycle === 'submitted'
					? 'Vos réponses sont remises'
					: lifecycle === 'closed'
						? 'Quiz clôturé'
						: 'Votre participation est terminée'
	);
	const lifecycleAnnouncement = $derived(
		lifecycle === 'active'
			? 'Le quiz a commencé. Vous pouvez répondre aux questions.'
			: lifecycle === null || lifecycle === 'lobby' || lifecycle === 'awaiting_admission'
				? ''
				: lifecycleTitle
	);
	const focusLifecycle = async () => {
		await tick();
		if (disposed) return;
		const heading = review
			? 'quiz-review-title'
			: lifecycle === 'active'
				? summaryOpen
					? 'quiz-summary-title'
					: 'quiz-question-title'
				: 'quiz-lifecycle-title';
		document.getElementById(heading)?.focus({ preventScroll: true });
	};
	const updateLifecycleFocus = async (previous: typeof lifecycle, focusedElement: Element | null) => {
		if (!previous) return;
		if (previous === lifecycle) {
			if (focusedElement?.id === 'quiz-lifecycle-title') {
				await tick();
				if (!focusedElement.isConnected) await focusLifecycle();
			}
			return;
		}
		if (lifecycle === 'active') {
			if (previous === 'lobby' || previous === 'awaiting_admission') {
				questionIndex = 0;
				summaryOpen = false;
				await focusLifecycle();
			} else {
				await tick();
				if (!focusedElement?.isConnected) await focusLifecycle();
			}
			return;
		}
		if (!lifecycle || lifecycle === 'lobby' || lifecycle === 'awaiting_admission') return;
		const closingOverlay = overviewOpen || confirmSubmit;
		overviewOpen = false;
		confirmSubmit = false;
		await tick();
		if (closingOverlay || !focusedElement?.isConnected || focusedElement === document.body) await focusLifecycle();
	};

	const send = (command: QuizSessionCommand) => {
		if (socket?.readyState !== WebSocket.OPEN) return false;
		socket.send(JSON.stringify(command));
		return true;
	};
	const flushAnswers = () => {
		if (!draft || !connected || !active || remaining === 0 || draft.conflict) return;
		draft = prepareQuizAnswerSave(draft, crypto.randomUUID());
		if (draft.pending && lastAnswerSent !== draft.pending.requestId && send(draft.pending))
			lastAnswerSent = draft.pending.requestId;
	};
	const receive = (raw: string) => {
		const message = readQuizSocketMessage(raw);
		if (!message) {
			protocolProblem =
				'La réponse du serveur est illisible. Conservez cet écran et prévenez l’enseignant ; la sauvegarde de vos derniers choix n’est pas confirmée.';
			return;
		}
		if (message.type === 'error') {
			if (message.requestId && incidentRequests.delete(message.requestId)) return;
			if (message.code === 'review_unavailable') {
				problem = 'La correction personnelle n’est plus disponible sur cette connexion.';
			} else if (message.code === 'connection_conflict') {
				yieldTab();
			} else if (['credentials_conflict', 'forbidden'].includes(message.code)) {
				revokeAccess();
			} else {
				submitting = false;
				pendingSubmit = null;
				problem = 'Le serveur a refusé cette action. Vos choix sont conservés ; prévenez l’enseignant.';
			}
			return;
		}
		if (view && message.view.revision < view.revision) return;
		if (participantId && participantId !== message.view.participant.id) return revokeAccess();
		participantId = message.view.participant.id;
		const previousLifecycle = lifecycle;
		const focusedElement = document.activeElement;
		protocolProblem = '';
		view = message.view;
		receivedAt = performance.now();
		now = receivedAt;
		connected = true;
		connecting = false;
		reconnectAttempt = 0;
		if (view.status === 'closed') {
			draft = null;
			summaryOpen = false;
			confirmSubmit = false;
			submitting = false;
			pendingSubmit = null;
		} else {
			draft = reconcileQuizAnswers(
				draft ?? createQuizAnswerDraft(),
				view.participant.answerVersion,
				view.participant.answers
			);
			if (draft.conflict) {
				submitting = confirmSubmit = false;
				pendingSubmit = null;
			}
		}
		if (message.type === 'ack') {
			incidentRequests.delete(message.receipt.requestId);
			if (message.review) {
				review = message.review;
				void focusReview();
			}
			if (message.receipt.type === 'submit') {
				submitting = false;
				pendingSubmit = null;
			}
		}
		if (view.participant.status !== 'active') {
			summaryOpen = false;
			confirmSubmit = false;
			submitting = false;
			pendingSubmit = null;
		} else if (pendingSubmit && connected) send(pendingSubmit);
		if (view.reviewAvailable && !reviewRequested && !review) {
			reviewRequested = true;
			send({ type: 'consume_review', requestId: crypto.randomUUID() });
		}
		flushAnswers();
		reportFullscreenExit();
		void updateLifecycleFocus(previousLifecycle, focusedElement);
	};
	const focusReview = async () => {
		await tick();
		document.getElementById('quiz-review-title')?.focus({ preventScroll: true });
	};
	let stopHeartbeat: (() => void) | undefined;
	const yieldTab = () => {
		if (disposed || view?.status === 'closed') return;
		releaseParticipationTab();
		elsewhere = true;
		view = null;
		protocolProblem = '';
		connected = connecting = false;
		submitting = confirmSubmit = summaryOpen = overviewOpen = false;
		pendingSubmit = null;
		clearTimeout(retry);
		stopHeartbeat?.();
		socket?.close();
		socket = null;
		problem = '';
	};
	const releaseParticipationTab = () => {
		releaseTab?.();
		releaseTab = null;
	};
	const revokeAccess = () => {
		clearSession();
		room = null;
		participationErased = true;
		problem = 'Cet accès a été retiré. Demandez un nouvel accès à l’enseignant.';
	};
	const acquireTab = (takeOver: boolean) => {
		if (requestingTab || disposed) return;
		requestingTab = true;
		let acquired = false;
		const options = takeOver ? { steal: true } : { ifAvailable: true };
		// Hold across network retries. Only an explicit takeover may displace a live tab.
		void navigator.locks
			.request('campus-quiz-participation:' + runId, options, (lock) => {
				requestingTab = false;
				if (disposed) return;
				if (!lock) return yieldTab();
				acquired = true;
				return new Promise<void>((release) => {
					releaseTab = release;
					elsewhere = false;
					problem = '';
					connect();
				});
			})
			.catch(() => {
				requestingTab = false;
				if (acquired) return yieldTab();
				// Some browsers expose Web Locks but block their use in private contexts.
				locksUnavailable = true;
				elsewhere = false;
				connect();
			});
	};
	const connect = () => {
		if (
			disposed ||
			elsewhere ||
			!room?.joined ||
			view?.status === 'closed' ||
			socket?.readyState === WebSocket.OPEN ||
			socket?.readyState === WebSocket.CONNECTING
		)
			return;
		if (!releaseTab && !locksUnavailable && navigator.locks) return acquireTab(false);
		clearTimeout(retry);
		lastAnswerSent = null;
		connecting = true;
		const url = new SvelteURL(endpoint, window.location.origin);
		url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
		stopHeartbeat?.();
		const current = new WebSocket(url);
		socket = current;
		current.onmessage = (event) => {
			if (isQuizSocketHeartbeat(event.data)) return;
			if (socket === current && !disposed && typeof event.data === 'string') receive(event.data);
		};
		const interrupted = (code: number, reason = '') => {
			if (socket !== current) return;
			socket = null;
			connected = false;
			connecting = false;
			if (code === 1008 && reason === 'Participation removed') {
				clearSession();
				room = null;
				$joinData.code = '';
				participationErased = true;
				problem = 'Votre participation à ce quiz a été effacée. Prévenez l’enseignant si nécessaire.';
				return;
			}
			if (disposed || view?.status === 'closed') return;
			if (code === 1008 && reason === 'Connection replaced') return yieldTab();
			if (code === 1008 && reason === 'Access revoked') return revokeAccess();
			if (code === 1008 || reconnectAttempt >= 5) {
				problem = 'La connexion à la salle est interrompue. Réessayez ou prévenez l’enseignant.';
				return;
			}
			retry = setTimeout(connect, Math.min(1000 * 2 ** reconnectAttempt++, 5000));
		};
		current.onclose = (event) => interrupted(event.code, event.reason);
		stopHeartbeat = startQuizSocketHeartbeat(current, () => interrupted(3001));
	};
	const loadRoom = async () => {
		loading = true;
		problem = '';
		try {
			const loaded = await readQuizRoom(endpoint);
			if (disposed) return;
			room = loaded;
			if (loaded.joined) connect();
		} catch (cause) {
			if (!disposed) problem = cause instanceof Error ? cause.message : 'La salle est indisponible. Réessayez.';
		} finally {
			if (!disposed) loading = false;
		}
	};
	const enterFullscreen = async () => {
		if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen)
			throw new Error(
				'Ce navigateur ne permet pas le plein écran nécessaire au quiz. Utilisez un ordinateur compatible et prévenez l’enseignant.'
			);
		if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
		fullscreen = !!document.fullscreenElement;
		if (!fullscreen) throw new Error('Le plein écran n’a pas été activé. Autorisez-le pour rejoindre la salle.');
	};
	const join = async (event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
		event.preventDefault();
		if (joining) return;
		const element = event.currentTarget;
		const validated = await joinForm.validateForm({ update: true, focusOnError: false });
		if (!validated.valid) {
			await focusFirstInvalidField(element);
			return;
		}
		joining = true;
		problem = '';
		try {
			if (fullscreenSupported) await enterFullscreen();
			await joinQuizRoom(endpoint, validated.data.code, fullscreen);
			if (!disposed) {
				$joinData.code = '';
				room = room ? { ...room, joined: true } : null;
				connect();
			}
		} catch (cause) {
			problem = cause instanceof Error ? cause.message : 'Impossible de rejoindre la salle. Réessayez.';
		} finally {
			joining = false;
		}
	};
	const restoreFullscreen = async () => {
		problem = '';
		try {
			await enterFullscreen();
		} catch (cause) {
			problem = cause instanceof Error ? cause.message : 'Réactivez le plein écran.';
		}
	};
	const choose = (optionId: string, checked: boolean) => {
		if (!question || !draft || !canAnswer) return;
		const current = draft.answers.find((answer) => answer.questionId === question.id)?.optionIds ?? [];
		const selected =
			question.type === 'multiple'
				? checked
					? [...new Set([...current, optionId])]
					: current.filter((id) => id !== optionId)
				: [optionId];
		draft = setQuizAnswer(draft, question.id, selected);
		flushAnswers();
	};
	const navigateQuestion = async (index: number) => {
		questionIndex = index;
		overviewOpen = false;
		summaryOpen = false;
		await tick();
		const heading = document.getElementById('quiz-question-title');
		heading?.focus({ preventScroll: true });
		heading?.scrollIntoView({ block: 'start' });
	};
	const showSummary = async () => {
		summaryVisited = true;
		summaryOpen = true;
		overviewOpen = false;
		await focusLifecycle();
		document.getElementById('quiz-summary-title')?.scrollIntoView({ block: 'start' });
	};
	const submit = () => {
		if (!draft || !saved || !connected || !canAnswer) return;
		problem = '';
		pendingSubmit = {
			type: 'submit',
			requestId: crypto.randomUUID(),
			answerVersion: draft.acknowledgedVersion
		};
		submitting = send(pendingSubmit);
		if (!submitting) pendingSubmit = null;
	};
	const reportIncident = (incident: 'focus' | 'fullscreen') => {
		if (!monitored || !connected || remaining === 0) return false;
		const requestId = crypto.randomUUID();
		if (!send({ type: 'report_incident', requestId, incident })) return false;
		incidentRequests.add(requestId);
		return true;
	};
	const reportFullscreenExit = () => {
		if (!fullscreenSupported || fullscreen || reportedFullscreenExit) return;
		reportedFullscreenExit = reportIncident('fullscreen');
	};
	const reportFocus = () => {
		const at = performance.now();
		if (at - lastFocusReport < 1000) return;
		lastFocusReport = at;
		reportIncident('focus');
	};
	const fullscreenChanged = () => {
		fullscreen = !!document.fullscreenElement;
		if (fullscreen) reportedFullscreenExit = false;
		else reportFullscreenExit();
	};
	const clearSession = () => {
		releaseParticipationTab();
		stopHeartbeat?.();
		disposed = true;
		clearTimeout(retry);
		socket?.close();
		socket = null;
		review = null;
		draft = null;
		summaryOpen = false;
		pendingSubmit = null;
		view = null;
		connected = false;
		incidentRequests.clear();
	};
	const expireReview = () => {
		clearSession();
		// Remove the private review before navigation, even if the destination cannot load offline.
		flushSync();
		window.location.replace(resolve('/modules/[contextId]', { contextId }));
	};
	const beforeUnload = (event: BeforeUnloadEvent) => {
		if (active) {
			event.preventDefault();
			event.returnValue = '';
		}
	};
	onMount(() => {
		const url = new SvelteURL(window.location.href);
		if (url.hash.startsWith('#code=')) {
			const shared = quizAccessCodeSchema.safeParse(url.hash.slice(6));
			if (shared.success) $joinData.code = formatQuizAccessCode(shared.data);
			replaceState(
				(resolve('/modules/[contextId]/quiz/[runId]', { contextId, runId }) + url.search) as ResolvedPathname,
				page.state
			);
		}
		fullscreenSupported = !!document.fullscreenEnabled && !!document.documentElement.requestFullscreen;
		fullscreen = !!document.fullscreenElement;
		void loadRoom();
		const clock = setInterval(() => {
			const previousLifecycle = lifecycle;
			const focusedElement = document.activeElement;
			now = performance.now();
			void updateLifecycleFocus(previousLifecycle, focusedElement);
		}, 500);
		return () => {
			clearInterval(clock);
			clearSession();
		};
	});
</script>

<svelte:window
	onpagehide={clearSession}
	onpageshow={(event) => {
		if (event.persisted) window.location.reload();
	}}
	onblur={reportFocus}
	onbeforeunload={beforeUnload}
	ononline={connect}
/>
<svelte:document
	onfullscreenchange={fullscreenChanged}
	onvisibilitychange={() => {
		if (document.hidden) reportFocus();
	}}
/>

<div class={['quiz-student', { answering: active }]}>
	<p role="status" aria-label="État du quiz" class="sr-only">{lifecycleAnnouncement}</p>
	<header class="student-mast">
		{#if !active}<Button href={resolve('/modules/[contextId]', { contextId })} variant="link" class="mb-3 min-h-11 px-0"
				><ArrowLeftIcon data-icon="inline-start" />Retour au cours</Button
			>{/if}
		{#if !view}<TeachingObject kind="quiz" size="large" />{/if}
		<h1>
			{view?.title ?? room?.title ?? 'Rejoindre le quiz'}
		</h1>
		{#if view}<p class="mt-2 text-sm text-muted-foreground">
				{view.participant.name} · repère {studentRosterMarker(view.participant.id)}
			</p>{/if}
	</header>
	{#if active && view}
		<div class="quiz-status">
			<div>
				<p class="font-medium">
					Temps restant <span
						class="ml-2 font-semibold tabular-nums"
						role="timer"
						aria-label={`Temps restant : ${timerText}`}>{timerText}</span
					>
				</p>
				<p role="status" class="mt-1 text-muted-foreground">
					{!connected
						? 'Connexion interrompue · Vos derniers choix restent sur cet écran'
						: protocolProblem
							? 'Sauvegarde non confirmée · Vos derniers choix restent sur cet écran'
							: draft?.conflict
								? 'Choix à vérifier'
								: saved
									? 'Réponses enregistrées'
									: 'Enregistrement des réponses…'}
				</p>
			</div>
			<Button
				variant="outline"
				class="min-h-11"
				onclick={() => {
					overviewOpen = true;
				}}><ListIcon data-icon="inline-start" />Questions · {answeredCount}/{view.questions.length}</Button
			>
		</div>{/if}
	<div class="exam-content">
		{#if displayedProblem}<Alert.Root variant="destructive" appearance="inline" class="mb-5"
				><CircleAlertIcon aria-hidden="true" /><Alert.Title
					>{problem ? 'Vérifiez votre accès' : 'Sauvegarde à vérifier'}</Alert.Title
				><Alert.Description>{displayedProblem}</Alert.Description></Alert.Root
			>{/if}
		{#if loading}<p role="status" class="py-8 text-muted-foreground">Ouverture de la salle…</p>
		{:else if !room}
			{#if !participationErased}<Button variant="outline" onclick={loadRoom}>Réessayer</Button>{/if}
		{:else if review}<QuizPersonalReview {review} onexpire={expireReview} />
		{:else if elsewhere}
			<section class="space-y-4" aria-labelledby="quiz-elsewhere">
				<h2 id="quiz-elsewhere" class="text-lg font-semibold" aria-live="polite">Quiz ouvert dans un autre onglet</h2>
				<p class="text-muted-foreground">
					Continuez là-bas ou reprenez ici avec les dernières réponses enregistrées. Le temps continue.
				</p>
				{#if draft && !saved}<p>
						Des choix de cet onglet n’ont pas été confirmés. Ils restent ici tant que cette page est ouverte.
					</p>{/if}
				<Button
					class="min-h-11"
					onclick={() => {
						if (!locksUnavailable && navigator.locks) acquireTab(true);
						else {
							elsewhere = false;
							connect();
						}
					}}>Reprendre ici</Button
				>
			</section>
		{:else if !view && !room.joined && room.status !== 'closed'}
			<section class="quiz-admission" aria-labelledby="quiz-join-title">
				<h2 id="quiz-join-title" class="text-lg font-semibold">Rejoindre la salle</h2>
				<p class="mt-2 text-sm leading-relaxed text-muted-foreground">
					L’enseignant vérifiera votre présence avant le démarrage.
				</p>
				{#if !fullscreenSupported}<p class="mt-4 text-sm text-muted-foreground">
						Vous pouvez rejoindre le quiz sans plein écran sur ce navigateur. Gardez cette page ouverte pendant le quiz.
					</p>{/if}
				<form method="POST" class="mt-5 flex flex-col gap-4" onsubmit={join} novalidate aria-busy={joining}>
					<Form.Field form={joinForm} name="code">
						<Form.Control id="quiz-access-code">
							{#snippet children({ props })}
								<Form.Label>Code individuel</Form.Label>
								<Input
									{...props}
									bind:value={$joinData.code}
									oninput={(event) => {
										if ($joinErrors.code)
											void joinForm.validate('code', { value: event.currentTarget.value, update: 'errors' });
									}}
									required
									disabled={joining}
									autocomplete="off"
									autocapitalize="characters"
									spellcheck={false}
									maxlength={40}
									placeholder="XXXX-XXXX-XXXX"
									class="quiz-code font-mono tracking-wider"
								/>
							{/snippet}
						</Form.Control>
						<Form.Description>12 caractères. Code perdu ? Demandez-le à l’enseignant.</Form.Description>
						<Form.FieldErrors />
					</Form.Field>
					<PrivacyNotice>
						Campus enregistre votre nom, vos réponses et vos horaires de participation. L’enseignant est informé des
						changements de fenêtre, d’onglet ou d’application{fullscreenSupported
							? ' et des sorties du plein écran'
							: ''}. Aucun enregistrement audio, vidéo ou d’écran.
					</PrivacyNotice>
					<Button type="submit" disabled={joining} class="min-h-12 w-full">
						{#if fullscreenSupported}<ExpandIcon data-icon="inline-start" />{/if}{joining
							? 'Connexion…'
							: fullscreenSupported
								? 'Passer en plein écran et rejoindre'
								: 'Rejoindre la salle'}
					</Button>
				</form>
			</section>
		{:else if !view && room.status === 'closed'}
			<h2 class="text-lg font-semibold">Ce quiz est clôturé</h2>
			<p class="mt-2 text-muted-foreground">La consultation personnelle n’est plus disponible.</p>
		{:else if !view}
			<p role="status" class="py-8 text-muted-foreground">
				{connecting ? 'Connexion à la salle…' : 'La connexion à la salle est interrompue.'}
			</p>
			{#if !connecting}<Button variant="outline" onclick={connect}>Reprendre la connexion</Button>{/if}
		{:else if view.status === 'closed'}
			<h2 id="quiz-lifecycle-title" tabindex="-1" class="lifecycle-title text-lg font-semibold">{lifecycleTitle}</h2>
			<p role="status" class="mt-2 text-muted-foreground">
				{participantStatus === 'deferred'
					? 'Votre passage est reporté. Contactez l’enseignant pour la nouvelle date.'
					: view.reviewAvailable && reviewRequested
						? 'Ouverture de votre correction…'
						: 'La consultation personnelle n’est plus disponible sur cet accès.'}
			</p>
		{:else if participantStatus === 'lobby' || participantStatus === 'awaiting_admission'}
			<h2 class="text-lg font-semibold">
				{participantStatus === 'lobby' ? 'Vous êtes dans la salle' : 'Admission en attente'}
			</h2>
			<p class="mt-2 text-muted-foreground">
				{participantStatus === 'lobby'
					? 'Gardez cet écran ouvert. L’enseignant va lancer le quiz.'
					: 'L’enseignant doit autoriser votre arrivée avant que vous puissiez répondre.'}
			</p>
			{@render fullscreenWarning()}
		{:else if active}
			{#if !connected}<div class="mb-5 flex flex-wrap items-center gap-3">
					<p class="text-sm text-destructive">Le temps continue pendant la coupure. Ne rechargez pas la page.</p>
					<Button variant="outline" class="min-h-11" onclick={connect} disabled={connecting}
						>{connecting ? 'Reconnexion…' : 'Reprendre la connexion'}</Button
					>
				</div>{/if}
			{#if draft?.conflict && remaining !== 0}
				<Alert.Root class="mb-5">
					<CircleAlertIcon aria-hidden="true" />
					<Alert.Title>Des réponses ont changé dans un autre onglet</Alert.Title>
					<Alert.Description>
						<p>
							Les cases cochées montrent vos choix locaux. La mention « Enregistrée » indique les réponses conservées.
						</p>
						<details>
							<summary class="min-h-11 cursor-pointer py-3 font-medium">Reprendre les réponses enregistrées</summary>
							<p>Les choix non enregistrés de cet onglet seront perdus. Vous pourrez ensuite modifier vos réponses.</p>
							<Button
								class="mt-2"
								disabled={!connected || !!protocolProblem}
								onclick={() => {
									if (!view || !active || !connected) return;
									draft = createQuizAnswerDraft(view.participant.answers, view.participant.answerVersion);
									problem = '';
									void focusLifecycle();
								}}>Remplacer mes choix locaux</Button
							>
						</details>
					</Alert.Description>
				</Alert.Root>
			{/if}
			{@render fullscreenWarning()}
			{#if remaining === 0}<h2 id="quiz-lifecycle-title" tabindex="-1" class="lifecycle-title text-lg font-semibold">
					{lifecycleTitle}
				</h2>
				<p role="status" class="mt-2 text-muted-foreground">
					Les réponses enregistrées sont figées. Les questions sans réponse valent zéro. Attendez la clôture par
					l’enseignant.
				</p>
			{:else if summaryOpen}
				<section class="answer-summary" aria-labelledby="quiz-summary-title">
					<h2 id="quiz-summary-title" tabindex="-1" class="question-title text-xl leading-snug font-medium">
						Vérifiez vos réponses
					</h2>
					<p class="mt-4 tabular-nums">
						{answeredCount} question{answeredCount > 1 ? 's' : ''} répondue{answeredCount > 1 ? 's' : ''} sur {view
							.questions.length}.
					</p>
					{#if unansweredQuestions.length}
						<p class="mt-2 text-sm leading-relaxed text-muted-foreground">Chaque question sans réponse vaut zéro.</p>
						<nav class="mt-6" aria-label="Questions sans réponse">
							<h3 class="mb-3 font-medium">Questions sans réponse</h3>
							<ol class="flex flex-col gap-2">
								{#each unansweredQuestions as item (item.id)}
									<li>
										<Button
											variant="outline"
											class="min-h-11 w-full justify-between gap-3"
											disabled={submitting}
											onclick={() => navigateQuestion(item.index)}
											><span>Question {item.index + 1}</span><span class="text-xs text-muted-foreground"
												>Sans réponse</span
											></Button
										>
									</li>
								{/each}
							</ol>
						</nav>
					{/if}
					<div class="answer-actions mt-4 flex flex-wrap justify-between gap-3">
						<Button
							variant="outline"
							class="min-h-11"
							disabled={submitting}
							onclick={() => navigateQuestion(questionIndex)}
							><ArrowLeftIcon data-icon="inline-start" />Revenir aux questions</Button
						>
						<Button
							class="min-h-11"
							disabled={!saved || !connected || !canAnswer}
							onclick={() => {
								confirmSubmit = true;
							}}>{submitting ? 'Remise en cours…' : 'Remettre définitivement'}</Button
						>
					</div>
				</section>
			{:else if question}
				<section class="question-work" aria-labelledby="quiz-question-title">
					<p class="mb-3 text-sm text-muted-foreground">
						Question {questionIndex + 1} sur {view.questions.length} · 1 point · {question.type === 'multiple'
							? 'Plusieurs réponses'
							: 'Une réponse'}
					</p>
					<h2
						id="quiz-question-title"
						tabindex="-1"
						class="question-title text-xl leading-snug font-medium wrap-anywhere whitespace-pre-wrap"
					>
						<QuizCode text={question.prompt} />
					</h2>
					{#if question.code}
						<div class="mt-3">
							<QuizCode label="Code de la question" language={question.codeLanguage} text={question.code} />
						</div>{/if}
					<Field.Set class="mt-4 gap-2"
						><Field.Legend class="sr-only"
							>Choisissez {question.type === 'multiple' ? 'les réponses' : 'une réponse'}</Field.Legend
						>
						{#if question.type === 'multiple'}<Field.Description
								>Pour obtenir le point, cochez toutes les bonnes réponses et aucune autre.</Field.Description
							>{/if}
						{#each question.options as option (option.id)}
							{@const selected =
								draft?.answers.find((answer) => answer.questionId === question.id)?.optionIds.includes(option.id) ??
								false}
							<label
								class={[
									'quiz-choice has-focus-visible:ring-2 has-focus-visible:ring-ring',
									{ 'cursor-pointer': canAnswer, 'cursor-not-allowed opacity-60': !canAnswer && !draft?.conflict }
								]}
							>
								<input
									type={question.type === 'multiple' ? 'checkbox' : 'radio'}
									name={`question-${question.id}`}
									value={option.id}
									checked={selected}
									disabled={!canAnswer}
									onchange={(event) => choose(option.id, event.currentTarget.checked)}
									class="mt-1 size-4 shrink-0 accent-primary"
								/>
								<span class="min-w-0 wrap-anywhere whitespace-pre-wrap"
									><QuizCode text={option.text} />
									{#if draft?.conflict && view.participant.answers.some((answer) => answer.questionId === question.id && answer.optionIds.includes(option.id))}
										<span class="mt-1 block text-sm font-medium text-primary">Enregistrée</span>
									{/if}
								</span>
							</label>
						{/each}
					</Field.Set>
					<Button
						variant="ghost"
						class="mt-1 min-h-11"
						disabled={!canAnswer || !hasSelection}
						onclick={() => {
							if (draft && question) {
								document.querySelector<HTMLInputElement>('.quiz-choice input:checked')?.focus();
								draft = setQuizAnswer(draft, question.id, []);
								flushAnswers();
							}
						}}>Effacer ma réponse</Button
					>
					<nav
						class="answer-actions mt-4 flex flex-wrap justify-between gap-3"
						aria-label="Navigation entre les questions"
					>
						<Button
							variant="outline"
							class="min-h-11"
							disabled={questionIndex === 0}
							onclick={() => navigateQuestion(questionIndex - 1)}
							><ArrowLeftIcon data-icon="inline-start" />Précédente</Button
						>
						{#if questionIndex < view.questions.length - 1}<Button
								class="min-h-11"
								onclick={() => navigateQuestion(questionIndex + 1)}
								>Suivante<ArrowRightIcon data-icon="inline-end" /></Button
							>
							{#if summaryVisited}
								<Button variant="outline" class="min-h-11 w-full" disabled={submitting} onclick={showSummary}>
									Vérifier mes réponses
								</Button>
							{/if}
						{:else}<Button class="min-h-11" disabled={submitting} onclick={showSummary}
								>Vérifier mes réponses<ArrowRightIcon data-icon="inline-end" /></Button
							>{/if}
					</nav>
				</section>
			{/if}
		{:else}
			<h2 id="quiz-lifecycle-title" tabindex="-1" class="lifecycle-title text-lg font-semibold">{lifecycleTitle}</h2>
			<p class="mt-2 leading-relaxed text-muted-foreground">
				{participantStatus === 'interrupted'
					? 'L’enseignant a arrêté votre participation. La note de ce quiz est zéro.'
					: 'Vous ne pouvez plus modifier vos réponses.'} Gardez cet écran ouvert jusqu’à la clôture par l’enseignant pour
				consulter votre correction.
			</p>
		{/if}
	</div>
</div>

{#snippet fullscreenWarning()}
	{#if fullscreenSupported && !fullscreen}<Alert.Root appearance="inline" class="mb-4"
			><Alert.Title>Le plein écran est désactivé</Alert.Title><Alert.Description
				><p>Cette sortie est signalée à l’enseignant.</p>
				<Button variant="outline" class="mt-1 min-h-11" onclick={restoreFullscreen}
					><ExpandIcon data-icon="inline-start" />Revenir en plein écran</Button
				></Alert.Description
			></Alert.Root
		>{/if}
{/snippet}

<Sheet.Root bind:open={overviewOpen}
	><Sheet.Content
		onCloseAutoFocus={(event) => {
			if (lifecycle !== 'active') {
				event.preventDefault();
				void focusLifecycle();
			}
		}}
		class="data-[side=right]:w-full data-[side=right]:sm:max-w-md"
		><Sheet.Header class="pr-16"
			><Sheet.Title>Vos questions</Sheet.Title><Sheet.Description
				>Vous pouvez changer vos réponses jusqu’à la remise définitive ou la fin du temps.</Sheet.Description
			></Sheet.Header
		>
		<nav class="min-h-0 overflow-y-auto px-4 pb-6" aria-label="Toutes les questions">
			<ol class="flex flex-col gap-2">
				{#each view?.questions ?? [] as item, index (item.id)}<li>
						<Button
							variant={index === questionIndex ? 'secondary' : 'ghost'}
							class="min-h-11 w-full justify-between gap-3"
							onclick={() => navigateQuestion(index)}
							aria-current={index === questionIndex ? 'step' : undefined}
							><span>Question {index + 1}</span><span class="text-xs text-muted-foreground"
								>{draft?.answers.some((answer) => answer.questionId === item.id && answer.optionIds.length)
									? 'Répondue'
									: 'Sans réponse'}</span
							></Button
						>
					</li>{/each}
			</ol>
		</nav></Sheet.Content
	></Sheet.Root
>
<AlertDialog.Root bind:open={confirmSubmit}
	><AlertDialog.Content
		bind:ref={submitDialog}
		onOpenAutoFocus={(event) => {
			// Bits UI's delayed autofocus can run after a server-driven close.
			event.preventDefault();
			if (confirmSubmit && submitDialog?.isConnected) submitDialog.focus({ preventScroll: true });
		}}
		onCloseAutoFocus={(event) => {
			if (review || lifecycle !== 'active') {
				event.preventDefault();
				void focusLifecycle();
			}
		}}
		><AlertDialog.Header
			><AlertDialog.Title>Remettre définitivement vos réponses ?</AlertDialog.Title><AlertDialog.Description
				>{answeredCount} question{answeredCount > 1 ? 's' : ''} répondue{answeredCount > 1 ? 's' : ''} sur {view
					?.questions.length ?? 0}. Les questions sans réponse valent zéro. Après la remise, vous ne pourrez plus
				modifier vos choix.</AlertDialog.Description
			></AlertDialog.Header
		><AlertDialog.Footer
			><AlertDialog.Cancel disabled={submitting}>Continuer le quiz</AlertDialog.Cancel><AlertDialog.Action
				onclick={submit}
				disabled={!saved || !connected || !canAnswer}
				>{submitting ? 'Remise en cours…' : 'Remettre définitivement'}</AlertDialog.Action
			></AlertDialog.Footer
		></AlertDialog.Content
	></AlertDialog.Root
>

<style>
	.quiz-student {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
		grid-template-areas: 'mast work' 'status work';
		grid-template-rows: auto 1fr;
		gap: 1.5rem clamp(2rem, 4vw, 4rem);
		max-width: 72rem;
		margin-inline: auto;
		align-items: start;
		padding-block: clamp(1rem, 3vw, 3rem) max(2rem, env(safe-area-inset-bottom, 0px));
	}
	.quiz-student:has(.quiz-admission) {
		grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.2fr);
		max-width: 63rem;
	}
	.quiz-student:has(.quiz-admission) .exam-content {
		background: var(--card);
		padding: clamp(1rem, 3.2vw, 2.5rem);
		border: 1px solid var(--border);
		border-radius: var(--radius-panel);
	}
	.student-mast {
		grid-area: mast;
		min-width: 0;
	}
	.student-mast h1 {
		font: 600 2.25rem/1.12 var(--font-reading);
		letter-spacing: -0.034em;
		overflow-wrap: anywhere;
	}
	.answering .student-mast h1 {
		font-size: 1.55rem;
	}
	.exam-content {
		grid-area: work;
		min-width: 0;
		border-top: 2px solid var(--workspace-divider);
		padding-top: 1.35rem;
	}
	.quiz-admission,
	.question-work,
	.answer-summary {
		max-width: 45rem;
		min-width: 0;
	}
	.quiz-admission h2,
	.question-title,
	.lifecycle-title {
		font: 600 1.8rem/1.2 var(--font-reading);
		letter-spacing: -0.019em;
	}
	.quiz-admission :global(.quiz-code) {
		min-height: 3.1rem;
		font-size: clamp(1rem, 4vw, 1.35rem);
	}
	.quiz-status {
		grid-area: status;
		display: grid;
		gap: 0.9rem;
		justify-items: start;
		min-width: 0;
		padding: 1rem 0;
		border-block: 1px solid var(--border);
		font-size: 0.875rem;
	}
	.quiz-status :global([role='timer']) {
		display: block;
		font: 600 2.25rem/1.15 var(--font-ui);
		margin: 0.25rem 0;
		font-variant-numeric: tabular-nums;
	}
	.question-title:focus-visible,
	.lifecycle-title:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: 0.4rem;
	}
	.quiz-choice {
		display: flex;
		align-items: baseline;
		gap: 0.85rem;
		min-height: 3rem;
		padding: 0.7rem 0.55rem;
		border-radius: var(--radius-control);
		touch-action: manipulation;
	}
	.quiz-choice:not(:has(:checked)) {
		box-shadow: inset 0 0 0 1px var(--border);
	}
	.quiz-choice:has(:checked) {
		background: var(--accent);
		color: var(--accent-foreground);
	}
	@media (min-width: 55rem) and (min-height: 38rem) {
		.quiz-status {
			position: sticky;
			top: 1rem;
		}
	}
	@media (max-width: 54.99rem) {
		.student-mast :global(.teaching-object) {
			display: none;
		}
		.quiz-student,
		.quiz-student:has(.quiz-admission) {
			display: block;
			max-width: 45rem;
		}
		.student-mast {
			padding-bottom: 0.85rem;
		}
		.student-mast h1 {
			font-size: 1.75rem;
		}
		.quiz-status {
			position: sticky;
			top: 0;
			z-index: 5;
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
			gap: 0.35rem 0.5rem;
			background: var(--background);
			padding: 0.6rem 0;
			border-top: 1px solid var(--workspace-divider);
			margin-bottom: 1rem;
		}
		.quiz-status > div {
			display: contents;
		}
		.quiz-status :global([role='timer']) {
			margin: 0;
			font-size: 1.125rem;
		}
		.quiz-status [role='status'] {
			grid-row: 2;
			grid-column: 1 / -1;
			margin: 0;
		}
		.answering .exam-content {
			border-top: 0;
			padding-top: 0;
		}
		.quiz-student:has(.quiz-admission) .exam-content {
			background: transparent;
			padding: 1rem 0 0;
			border: 0;
			border-top: 1px solid var(--workspace-divider);
			border-radius: 0;
		}
		.quiz-admission h2,
		.question-title,
		.lifecycle-title {
			font-size: 1.45rem;
		}
		.answering .student-mast h1 {
			font-size: 1.25rem;
		}
		.exam-content :global(:focus) {
			scroll-margin-block-start: 9rem;
		}
	}
	@media (max-width: 34rem) {
		.answer-actions {
			gap: 0.6rem;
			padding-bottom: env(safe-area-inset-bottom);
		}
		.answer-actions :global(button) {
			flex: 1 1 7.5rem;
		}
		.answer-actions :global(button:last-child:not(:nth-child(2))) {
			flex-basis: 100%;
		}
		.answer-summary .answer-actions :global(button) {
			flex-basis: 100%;
		}
		.question-work > :global(button) {
			width: 100%;
		}
	}
	@media (max-height: 34rem), (max-width: 22rem) {
		.quiz-status {
			position: static;
		}
		.exam-content :global(:focus) {
			scroll-margin-block-start: 1rem;
		}
	}
	@media (hover: hover) and (pointer: fine) {
		.quiz-choice:not(:has(input:disabled, :checked)):hover {
			background: var(--muted);
		}
	}
</style>
