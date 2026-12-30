<script lang="ts">
	import QuizEmailRoom from './QuizEmailRoom.svelte';
	import QuizAdmissionCards from './QuizAdmissionCards.svelte';
	import QuizRoomAccessAction from './QuizRoomAccessAction.svelte';
	import { isQuizSocketHeartbeat, startQuizSocketHeartbeat } from '#lib/quizzes/socket-heartbeat.js';
	import { onMount, tick, untrack } from 'svelte';
	import { MediaQuery, SvelteURL } from 'svelte/reactivity';
	import { goto, beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import { z } from 'zod';
	import { Popover } from 'bits-ui';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod as zod4, zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import { quizAccessCodeSchema, formatQuizAccessCode } from '#lib/domain/quiz-admission.js';
	import { quizDraftSchema } from '#lib/domain/quiz-content.js';
	import { currentAcademicYear } from '#lib/domain/academic-year.js';
	import { rosterHomonymNames, rosterNameKey, studentRosterMarker } from '#lib/domain/roster-import.js';
	import { localSearch } from '#lib/teaching/workspace-search.js';
	import {
		quizCloseReason,
		type QuizCloseDecision,
		quizTeacherProjectionSchema,
		type QuizSessionCommand
	} from '#lib/domain/quiz-session.js';
	import {
		confirmQuizRoomCommand,
		quizParticipantLabels,
		quizRoomPageSchema,
		quizRoomCandidatesSchema,
		quizTimeRemaining,
		type QuizRoomCandidate,
		type QuizRoomPage
	} from '#lib/quizzes/teacher-room.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { saveTeaching, TeachingRequestError } from '#lib/teaching/api.js';
	import { formatDurationSeconds } from '#lib/teaching/duration.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import ActionNotice from '#lib/components/ActionNotice.svelte';
	import PrivacyNotice from '#lib/components/legal/PrivacyNotice.svelte';
	import { focusFirstInvalidField } from '#lib/client/form-feedback.js';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import CopyButton from '#lib/components/shared/CopyButton.svelte';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Play from '@lucide/svelte/icons/play';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Clock from '@lucide/svelte/icons/clock';

	let { data }: { data: QuizRoomPage } = $props();
	const initial = untrack(() => data);
	const classLabel = `${initial.context.className}${initial.context.academicYear !== currentAcademicYear(new Date(initial.view.serverNow)) ? ` · ${initial.context.academicYear}` : ''}`;
	const endpoint = `/api/teaching/quiz-rooms/${initial.run.id}`;
	let view = $state.raw(initial.view);
	let excludedIds = $state.raw<string[]>([]);
	let serverNow = $state(initial.view.serverNow);
	let clockOffset = initial.view.serverNow - Date.now();
	let connection = $state<'connecting' | 'live' | 'paused'>('connecting');
	let selectedId = $state<string | null>(null);
	let detailOpen = $state(false);
	let hydrated = $state(false);
	let personalAccess = $state.raw<{ id: string; code: string } | null>(null);
	let loadingAccess = $state<string | null>(null);
	let detailTrigger: HTMLElement | undefined;
	const wideScreen = new MediaQuery('(min-width: 1280px)');
	let inspectorTop = $state(88);
	const trackHeader = (element: HTMLElement) => {
		const update = () => {
			inspectorTop = Math.ceil(element.getBoundingClientRect().bottom + 8);
		};
		const observer = new ResizeObserver(update);
		observer.observe(element);
		window.addEventListener('scroll', update, { passive: true });
		update();
		return () => {
			observer.disconnect();
			window.removeEventListener('scroll', update);
		};
	};
	let errorMessage = $state('');
	let notice = $state('');
	let pending = $state(false);
	let pendingCommand = $state.raw<QuizSessionCommand | null>(null);
	let blocked = $state(false);
	let abandonmentPending = $state(initial.abandonmentPending === true);
	let transferPending = $state(initial.transferPending === true);
	let initializationPending = $state(initial.initializationPending === true);
	let refreshing = $state(false);
	const confirmationLabels = {
		close: 'Clôturer et noter',
		interrupt: 'Interrompre avec zéro',
		remove_expected: 'Retirer sans noter',
		replace_device: 'Remplacer l’accès',
		remove_lobby: 'Libérer l’accès',
		abandon_lobby: 'Abandonner la salle'
	};
	type ConfirmationCommand = Extract<QuizSessionCommand, { type: keyof typeof confirmationLabels }>;
	let confirmCommand = $state.raw<ConfirmationCommand | null>(null);
	let cancelButton = $state<HTMLElement | null>(null);
	let confirmOpen = $state(false);
	let grades = $state.raw<{ reported: number; conflicts: string[] } | null>(null);
	let retakeOpen = $state(false);
	let candidates = $state.raw<QuizRoomCandidate[]>([]);
	let candidatesLoading = $state(false);
	let candidatesError = $state('');
	let retakeInput = $state.raw<{
		id: string;
		quizId: string;
		expectedQuizRevision: number;
		sourceRunId: string;
		participantIds: string[];
	} | null>(null);
	let allowNavigation = false;
	let socket: WebSocket | undefined;
	let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	let stopped = false;
	let retryCount = 0;
	let rosterQuery = $state('');
	let searchInput = $state<HTMLInputElement | null>(null);
	let rosterFilter = $state('');
	const filters = [
		{ id: '', label: 'Toute la classe', states: [] },
		{ id: 'admission', label: 'À admettre', states: ['not_joined', 'awaiting_admission'] },
		{ id: 'ready', label: 'Prêts', states: ['lobby'] },
		{ id: 'active', label: 'En cours', states: ['active'] },
		{ id: 'incidents', label: 'Signalements', states: ['interrupted'] },
		{ id: 'complete', label: 'Terminés', states: ['submitted', 'expired', 'closed'] },
		{ id: 'absent', label: 'Absents', states: ['absent'] },
		{ id: 'deferred', label: 'Reportés', states: ['deferred'] }
	];
	const filteredRoster = $derived.by(() => {
		const filter = filters.find((entry) => entry.id === rosterFilter);
		const matches = localSearch(rosterQuery);
		return view.participants.filter(
			(entry) =>
				(!rosterQuery || matches(entry.name + ' ' + studentRosterMarker(entry.id))) &&
				(!filter?.id ||
					filter.states.includes(entry.status) ||
					(filter.id === 'incidents' && entry.incidents.focus + entry.incidents.fullscreen > 0))
		);
	});
	const homonyms = $derived(rosterHomonymNames(view.participants.map(({ name }) => name)));
	const roomName = ({ id, name }: { id: string; name: string }) =>
		homonyms.has(rosterNameKey(name)) ? `${name}, repère ${studentRosterMarker(id)}` : name;
	const selected = $derived(view.participants.find((participant) => participant.id === selectedId));
	const decisionName = $derived.by(() => {
		const command = confirmCommand;
		const person =
			command && 'participantId' in command
				? view.participants.find((entry) => entry.id === command.participantId)
				: null;
		return person ? roomName(person) : '';
	});
	const readyCount = $derived(view.participants.filter((participant) => participant.status === 'lobby').length);
	const startReview = $derived({
		revision: view.rosterRevision,
		participantIds: view.participants
			.filter(({ id, status }) => status === 'lobby' && !excludedIds.includes(id))
			.map(({ id }) => id)
	});
	const hiddenParticipants = $derived(
		startReview.participantIds.length -
			filteredRoster.filter(({ id, status }) => status === 'lobby' && !excludedIds.includes(id)).length
	);
	const resetFilters = () => {
		rosterQuery = '';
		rosterFilter = '';
		searchInput?.focus();
	};
	const completedCount = $derived(
		view.participants.filter((participant) => ['submitted', 'expired', 'closed'].includes(participant.status)).length
	);
	const deferredCount = $derived(view.participants.filter((p) => p.status === 'deferred').length);
	const absentCount = $derived(view.participants.filter((participant) => participant.status === 'absent').length);
	const interruptedCount = $derived(
		view.participants.filter((participant) => participant.status === 'interrupted').length
	);
	let choices = $state<Record<string, QuizCloseDecision | ''>>({});
	const closingRows = $derived(
		confirmOpen && confirmCommand?.type === 'close'
			? view.participants
					.filter(quizCloseReason)
					.sort((a, b) => Number(a.status === 'not_joined') - Number(b.status === 'not_joined'))
			: []
	);
	const unclaimed = $derived(closingRows.filter((p) => p.status === 'not_joined' && !p.connected && !choices[p.id]));
	const decisions = $derived(
		closingRows.flatMap((p) => {
			const decision = choices[p.id];
			return decision ? [{ participantId: p.id, decision }] : [];
		})
	);
	const remainingChoices = $derived(closingRows.length - decisions.length);
	const plannedDeferrals = $derived(decisions.filter((d) => d.decision === 'defer').length);
	const confirmedZeros = $derived(decisions.length - plannedDeferrals);
	const closeDisabled = $derived(remainingChoices > 0 || view.status !== 'running');
	const activeCount = $derived(view.participants.filter((p) => p.status === 'active').length);
	const disconnectedCount = $derived(view.participants.filter((p) => p.status === 'active' && !p.connected).length);
	const maxDeadline = $derived(
		Math.max(
			0,
			...view.participants
				.filter((participant) => participant.status === 'active')
				.map((participant) => participant.deadlineAt ?? 0)
		)
	);
	const studentPath = resolve('/modules/[contextId]/quiz/[runId]', {
		contextId: initial.context.publicContextId,
		runId: initial.run.id
	});
	const personalLink = (code: string) => new URL(studentPath + '#code=' + code, window.location.origin).href;
	const busy = $derived(pending || !!pendingCommand || blocked);
	const abandonDisabled = $derived(pending || !!pendingCommand || refreshing);
	const abandoned = $derived(view.status === 'closed' && view.startedAt === null);
	const followUpRunId = $derived(abandoned ? (initial.run.sourceRunId ?? initial.run.id) : initial.run.id);
	const showDetail = (participantId: string, trigger: EventTarget | null) => {
		personalAccess = null;
		selectedId = participantId;
		detailTrigger = trigger instanceof HTMLElement ? trigger : undefined;
		detailOpen = true;
	};
	const addTimeSchema = z.strictObject({
		seconds: z.int().min(1, 'Ajoutez au moins une seconde.').max(14400, 'Le supplément est limité à quatre heures.')
	});
	const timeForm = superForm(defaults({ seconds: 60 }, zod4(addTimeSchema)), {
		SPA: true,
		dataType: 'json',
		validators: zod4Client(addTimeSchema),
		applyAction: 'never',
		invalidateAll: false,
		resetForm: false,
		taintedMessage: false,
		validationMethod: 'submit-only',
		scrollToError: 'off',
		autoFocusOnError: false
	});
	const { form: timeData, errors: timeErrors } = timeForm;
	const retakeSchema = z.strictObject({
		participantIds: z.array(z.uuid()).min(1, 'Sélectionnez au moins un étudiant.')
	});
	const retakeForm = superForm(defaults({ participantIds: [] as string[] }, zod4(retakeSchema)), {
		dataType: 'json',
		validators: zod4Client(retakeSchema),
		applyAction: 'never',
		invalidateAll: false,
		resetForm: false,
		taintedMessage: false,
		validationMethod: 'submit-only',
		scrollToError: 'off',
		autoFocusOnError: false
	});
	const retakeTransport = createFormActionTransport(retakeForm);
	const { form: retakeData, allErrors: retakeAllErrors } = retakeForm;

	const acceptView = (value: unknown) => {
		const next = quizTeacherProjectionSchema.parse(value);
		if (next.id !== initial.run.id) throw new Error('Unexpected quiz room.');
		if (next.revision < view.revision) return;
		if (next.status !== 'lobby') excludedIds = [];
		else if (excludedIds.length > 0) {
			const roster = new Set(next.participants.map(({ id }) => id));
			excludedIds = excludedIds.filter((id) => roster.has(id));
		}
		if (confirmOpen && confirmCommand?.type === 'close') {
			const previous = new Map(view.participants.map((p) => [p.id, p]));
			for (const row of next.participants) {
				const before = previous.get(row.id);
				if (
					!before ||
					before.status !== row.status ||
					before.connected !== row.connected ||
					before.answerVersion !== row.answerVersion
				)
					choices[row.id] = '';
			}
			if (next.status === 'closed') {
				confirmOpen = false;
				confirmCommand = null;
			}
		}
		if (next.status === 'closed' && view.status !== 'closed' && next.startedAt !== null) transferPending = true;
		view = next;
		clockOffset = next.serverNow - Date.now();
		serverNow = next.serverNow;
	};
	let stopHeartbeat: (() => void) | undefined;
	const connect = () => {
		if (stopped || initializationPending) return;
		clearTimeout(reconnectTimer);
		if (socket) {
			socket.onclose = null;
			socket.close();
		}
		connection = 'connecting';
		const url = new SvelteURL(endpoint, window.location.href);
		url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
		stopHeartbeat?.();
		const current = new WebSocket(url);
		socket = current;
		current.onmessage = (event) => {
			if (stopped || socket !== current) return;
			if (isQuizSocketHeartbeat(event.data)) return;
			try {
				const message: unknown = JSON.parse(String(event.data));
				const parsed = z.object({ type: z.literal('state'), view: quizTeacherProjectionSchema }).safeParse(message);
				if (!parsed.success) return;
				acceptView(parsed.data.view);
				connection = 'live';
				retryCount = 0;
			} catch {
				current.close();
			}
		};
		const interrupted = () => {
			if (stopped || socket !== current) return;
			socket = undefined;
			connection = 'paused';
			if (retryCount < 5) reconnectTimer = setTimeout(connect, Math.min(15000, 1000 * 2 ** retryCount++));
		};
		current.onclose = interrupted;
		stopHeartbeat = startQuizSocketHeartbeat(current, interrupted);
	};
	onMount(() => {
		hydrated = true;
		if (!transferPending && initial.view.status === 'closed' && page.url.searchParams.get('nouvelle-salle') === '1')
			void showNewRoom();
		connect();
		const timer = setInterval(() => {
			serverNow = Date.now() + clockOffset;
		}, 1000);
		return () => {
			stopped = true;
			stopHeartbeat?.();
			clearInterval(timer);
			clearTimeout(reconnectTimer);
			socket?.close();
		};
	});
	const refresh = async () => {
		if (refreshing || pending) return;
		refreshing = true;
		errorMessage = '';
		notice = '';
		try {
			const response = await fetch(endpoint, { credentials: 'same-origin' });
			if (!response.ok) throw new Error('Unavailable room.');
			const current = quizRoomPageSchema.parse(await response.json());
			acceptView(current.view);
			abandonmentPending = current.abandonmentPending === true;
			transferPending = current.transferPending === true;
			const becameAvailable = initializationPending && !current.initializationPending;
			initializationPending = current.initializationPending === true;
			if (becameAvailable && view.status !== 'closed') connect();
			blocked = false;
			errorMessage = '';
			notice = 'État de la salle actualisé.';
		} catch {
			errorMessage = 'Actualisation impossible. L’état affiché est conservé ; réessayez.';
		} finally {
			refreshing = false;
		}
	};
	const execute = async (command: QuizSessionCommand) => {
		if (pending) return;
		pending = true;
		pendingCommand = command;
		errorMessage = '';
		notice = '';
		try {
			const result = await saveTeaching(endpoint, command, 'POST', command.requestId, (payload) =>
				confirmQuizRoomCommand(initial.run.id, command, payload)
			);
			acceptView(result.view);
			if (command.type === 'remove_lobby' || command.type === 'replace_device') personalAccess = null;
			if (command.type === 'abandon_lobby') {
				personalAccess = null;
				blocked = false;
				abandonmentPending = false;
				initializationPending = false;
			}
			if (result.grades) {
				grades = result.grades;
				transferPending = false;
			}
			pendingCommand = null;
			if (command.type === 'replace_device') notice = 'Le nouvel accès est disponible.';
		} catch (cause) {
			errorMessage = cause instanceof Error ? cause.message : 'Action non confirmée. Réessayez.';
			if (cause instanceof TeachingRequestError && command.type === 'add_time' && cause.fields.seconds)
				timeErrors.set({ seconds: [cause.fields.seconds] });
			if (
				cause instanceof TeachingRequestError &&
				cause.decodedServerError &&
				cause.status >= 400 &&
				cause.status < 500
			) {
				pendingCommand = null;
				blocked = cause.status === 409;
			}
		} finally {
			pending = false;
		}
	};
	const issue = (
		command:
			| Omit<Extract<QuizSessionCommand, { type: 'start' }>, 'requestId'>
			| { type: 'close' | 'abandon_lobby' }
			| {
					type: 'admit_late' | 'interrupt' | 'remove_lobby' | 'remove_expected' | 'replace_device';
					participantId: string;
			  }
	) => {
		if (command.type === 'abandon_lobby' ? abandonDisabled : busy) return;
		const input: Extract<QuizSessionCommand, { type: typeof command.type }> = {
			...command,
			requestId: crypto.randomUUID()
		};
		if (input.type !== 'start' && input.type !== 'admit_late') {
			if (input.type === 'close') choices = {};
			confirmCommand = input;
			confirmOpen = true;
		} else void execute(input);
	};
	const addTime = async (event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
		event.preventDefault();
		const element = event.currentTarget;
		if (busy || !selected) return;
		const checked = await timeForm.validateForm({ update: true, focusOnError: false });
		if (!checked.valid) {
			await focusFirstInvalidField(element);
			return;
		}
		await execute({
			type: 'add_time',
			requestId: crypto.randomUUID(),
			participantId: selected.id,
			seconds: checked.data.seconds,
			expectedExtraSeconds: selected.extraSeconds
		});
	};
	const revealAccess = async (id: string) => {
		loadingAccess = id;
		errorMessage = '';
		try {
			const response = await fetch(endpoint + '/admissions', {
				method: 'POST',
				credentials: 'same-origin',
				cache: 'no-store',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ participantId: id })
			});
			if (!response.ok) throw new Error('Le code individuel est indisponible. Actualisez la salle et réessayez.');
			const { code } = z.object({ code: quizAccessCodeSchema }).parse(await response.json());
			if (selectedId === id && detailOpen) personalAccess = { id, code };
		} catch (cause) {
			if (selectedId === id) errorMessage = cause instanceof Error ? cause.message : 'Code indisponible.';
		} finally {
			if (loadingAccess === id) loadingAccess = null;
		}
	};
	const showNewRoom = async () => {
		retakeOpen = true;
		if (retakeInput || candidatesLoading) return;
		candidatesLoading = true;
		candidatesError = '';
		try {
			const response = await fetch(`/api/teaching/quiz-rooms/${followUpRunId}/candidates`, {
				credentials: 'same-origin'
			});
			if (!response.ok) throw new Error('La liste des étudiants est indisponible. Réessayez.');
			candidates = quizRoomCandidatesSchema.parse(await response.json());
			$retakeData.participantIds = $retakeData.participantIds.filter((id) =>
				candidates.some((entry) => entry.id === id)
			);
		} catch {
			candidatesError = 'La liste des étudiants est indisponible. Réessayez.';
		} finally {
			candidatesLoading = false;
		}
	};
	const createRetake = async (event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
		event.preventDefault();
		const element = event.currentTarget;
		if (pending || candidatesLoading || candidatesError) return;
		const checked = await retakeForm.validateForm({ update: true, focusOnError: false });
		if (!checked.valid) {
			await focusFirstInvalidField(element);
			return;
		}
		pending = true;
		errorMessage = '';
		try {
			if (!retakeInput) {
				const response = await fetch(`/api/teaching/quizzes/${initial.quiz.id}`, {
					credentials: 'same-origin'
				});
				if (!response.ok) throw new Error('Le quiz est indisponible. Réessayez.');
				const quiz = quizDraftSchema.parse(await response.json());
				if (quiz.id !== initial.quiz.id) throw new Error('Référence du quiz invalide.');
				retakeInput = {
					id: crypto.randomUUID(),
					quizId: quiz.id,
					expectedQuizRevision: quiz.revision,
					sourceRunId: followUpRunId,
					participantIds: [...checked.data.participantIds]
				};
			}
			const opening = retakeInput;
			const result = await retakeTransport.submit(
				resolve('/enseignant/quiz/[runId]', { runId: opening.sourceRunId }) + '?/createRetake',
				opening,
				(payload) => {
					const projected = quizTeacherProjectionSchema.parse(payload);
					if (projected.id !== opening.id) throw new Error('Unexpected retake.');
					return projected;
				}
			);
			retakeInput = null;
			allowNavigation = true;
			await goto(resolve('/enseignant/quiz/[runId]', { runId: result.id }));
		} catch (cause) {
			allowNavigation = false;
			errorMessage =
				cause instanceof Error ? cause.message : 'Rattrapage non confirmé. Réessayez avec la même sélection.';
			if (
				cause instanceof TeachingRequestError &&
				cause.decodedServerError &&
				cause.status >= 400 &&
				cause.status < 500
			)
				retakeInput = null;
		} finally {
			pending = false;
		}
	};
	beforeNavigate((navigation) => {
		if (!allowNavigation && (pending || pendingCommand || retakeInput)) navigation.cancel();
	});
</script>

{#snippet participationNotice()}
	<PrivacyNotice>
		Les noms, réponses, horaires et signalements servent au suivi et à l’évaluation du quiz. Les changements de fenêtre
		et sorties du plein écran ne prouvent pas, à eux seuls, une fraude.
	</PrivacyNotice>
{/snippet}

<section class="quiz-room">
	<div class="room-toolbar" role="region" aria-label="Contexte et commandes du quiz" {@attach trackHeader}>
		<div class="room-title">
			<a href={resolve('/enseignant/modules/[moduleId]/quiz', { moduleId: initial.quiz.moduleId })}
				><ArrowLeft aria-hidden="true" />Quiz du module</a
			>
			<h1>{view.title}</h1>
			<p>{classLabel}{initial.run.sourceRunId ? ' · Rattrapage' : ''}</p>
		</div>
		<div class="room-live-actions">
			{@render roomClock()}{@render primaryAction()}
		</div>
	</div>

	{#if connection === 'paused' && view.status !== 'closed'}<Alert.Root
			><CircleAlert /><Alert.Title>Le direct est interrompu</Alert.Title><Alert.Description
				>Les réponses déjà confirmées restent enregistrées. L’état affiché peut être ancien.<Button
					variant="outline"
					size="sm"
					class="mt-3"
					onclick={() => {
						retryCount = 0;
						connect();
					}}>Reconnecter le direct</Button
				></Alert.Description
			></Alert.Root
		>{/if}
	{#if !detailOpen && !retakeOpen}{@render roomFeedback()}{/if}
	<ActionNotice message={notice} />
	<div class="room-desk">
		<aside class="room-context" aria-labelledby="room-stage">
			<h2 id="room-stage">
				{initializationPending
					? 'Ouverture incomplète'
					: view.status === 'lobby'
						? 'Admission'
						: view.status === 'running'
							? 'Épreuve en cours'
							: abandoned
								? 'Salle abandonnée'
								: 'Résultats'}
			</h2>
			<div class="stage-progress">{@render roomProgress()}</div>
			{#if !abandoned && !initializationPending}
				<div class="student-links" role="group" aria-label="Accès étudiant">
					{#if view.status === 'lobby'}
						<QuizEmailRoom {endpoint} />
						<QuizAdmissionCards {endpoint} participants={view.participants} {personalLink} />
					{/if}
					<CopyButton
						href
						value={studentPath}
						label="Copier le lien étudiant"
						size="icon"
						variant="outline"
						failure="Copie impossible. Copiez le lien ci-dessous."
					/>
					<QuizRoomAccessAction
						href={studentPath}
						target="_blank"
						rel="noopener noreferrer"
						label="Ouvrir le quiz étudiant · nouvel onglet"
					>
						<ExternalLink aria-hidden="true" />
					</QuizRoomAccessAction>
				</div>
			{/if}
			{#if view.status === 'closed'}
				<div class="flex flex-wrap items-center justify-between gap-3">
					<p role="status" class="text-sm text-muted-foreground">
						{#if abandoned}
							Aucune note ni absence enregistrée.
						{:else if pendingCommand?.type === 'close' && pending}
							Transfert des notes en cours…
						{:else if transferPending}
							Le transfert des notes reste à confirmer.
						{:else if grades}
							{grades.reported} {grades.reported > 1 ? 'notes transférées' : 'note transférée'}.
						{:else}
							Les notes se vérifient dans la grille de notation.
						{/if}
					</p>
					<div class="flex flex-wrap gap-2">
						{#if transferPending && !pendingCommand}<Button
								disabled={busy}
								onclick={() => execute({ type: 'close', requestId: crypto.randomUUID() })}>Terminer le transfert</Button
							>{/if}
						{#if !abandoned}<Button
								disabled={busy || transferPending}
								variant="outline"
								href={`${resolve('/enseignant/notation')}?${new URLSearchParams({ module: initial.quiz.moduleId, contexte: initial.run.contextId })}` as ResolvedPathname}
								>Vérifier les notes</Button
							>{/if}<Button disabled={busy || abandonmentPending || transferPending} onclick={showNewRoom}
							>Nouvelle salle</Button
						>
					</div>
				</div>
				{#if grades?.conflicts.length}<Alert.Root variant="destructive"
						><CircleAlert /><Alert.Title
							>{grades.conflicts.length} note{grades.conflicts.length > 1 ? 's' : ''} à vérifier</Alert.Title
						><Alert.Description
							>Une note a été modifiée séparément. La valeur existante est conservée : {view.participants
								.filter((entry) => grades?.conflicts.includes(entry.id))
								.map((entry) => entry.name)
								.join(', ')}. Vérifiez la grille avant de corriger.</Alert.Description
						></Alert.Root
					>{/if}
			{/if}
			<div class="privacy-detail">
				{#if hydrated}
					<Popover.Root>
						<Popover.Trigger>
							{#snippet child({ props })}
								<Button {...props} variant="ghost" class="min-h-11 px-2">Données de participation</Button>
							{/snippet}
						</Popover.Trigger>
						<Popover.Portal>
							<Popover.Content
								role="dialog"
								aria-label="Données de participation"
								align="start"
								sideOffset={6}
								collisionPadding={12}
								class="z-50 max-h-(--bits-popover-content-available-height) w-88 max-w-(--bits-popover-content-available-width) overflow-y-auto rounded-container border bg-popover px-4 text-popover-foreground shadow-sm"
							>
								{@render participationNotice()}
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
				{:else}
					<details>
						<summary>Données de participation</summary>
						{@render participationNotice()}
					</details>
				{/if}
			</div>
		</aside>
		<div class="room-roster" hidden={initializationPending}>
			<h2>Participants</h2>
			{#if view.participants.length > 1 || rosterQuery || rosterFilter}
				<div class="room-filters grid gap-3">
					<label class="grid min-w-0 gap-1 text-sm font-medium"
						>Rechercher un étudiant<Input
							type="search"
							bind:ref={searchInput}
							bind:value={rosterQuery}
							placeholder="Nom ou repère"
						/></label
					>
					<label class="grid min-w-0 gap-1 text-sm font-medium"
						>Suivi des étudiants<NativeSelect.Root bind:value={rosterFilter} class="w-full"
							>{#each filters as filter (filter.id)}<NativeSelect.Option value={filter.id}
									>{filter.label}</NativeSelect.Option
								>{/each}</NativeSelect.Root
						></label
					>
				</div>
				{#if (rosterQuery || rosterFilter) && filteredRoster.length}
					<div class="flex flex-wrap items-center gap-x-3">
						<p class="text-sm text-muted-foreground tabular-nums" role="status">
							{filteredRoster.length} sur {view.participants.length} étudiants
						</p>
						<Button variant="link" onclick={resetFilters}>Réinitialiser les filtres</Button>
					</div>
				{/if}
			{/if}
			<div class="room-table">
				<Table.Root
					><Table.Caption class="sr-only">Suivi individuel du quiz {view.title}</Table.Caption><Table.Header
						><Table.Row
							><Table.Head>Étudiant</Table.Head><Table.Head>État</Table.Head>{#if view.status !== 'lobby'}<Table.Head
									class="hidden text-right sm:table-cell">Progression</Table.Head
								><Table.Head class="hidden text-right md:table-cell"
									>{view.status === 'closed' ? 'Points' : 'Temps restant'}</Table.Head
								>{/if}<Table.Head class="text-right"><span class="sr-only">Détail</span></Table.Head></Table.Row
						></Table.Header
					><Table.Body>
						{#each filteredRoster as participant (participant.id)}<Table.Row
								data-state={selectedId === participant.id && detailOpen ? 'selected' : undefined}
								><Table.Cell class="max-w-72 whitespace-normal"
									><button
										type="button"
										class="inline-flex min-h-11 min-w-11 items-center rounded-sm text-left font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
										aria-label={`Sélectionner ${roomName(participant)}`}
										onclick={(event) => showDetail(participant.id, event.currentTarget)}>{participant.name}</button
									>
									<span class="block text-xs text-muted-foreground">Repère {studentRosterMarker(participant.id)}</span>
									{#if view.status === 'lobby' && participant.status === 'lobby'}
										<Field.Field orientation="horizontal" class="min-h-11 items-center gap-2">
											<Checkbox
												id={`review-${studentRosterMarker(participant.id)}`}
												aria-label={`Inclure ${participant.name}, repère ${studentRosterMarker(participant.id)}`}
												disabled={busy}
												checked={!excludedIds.includes(participant.id)}
												onCheckedChange={(checked) => {
													excludedIds = checked
														? excludedIds.filter((id) => id !== participant.id)
														: [...excludedIds, participant.id];
												}}
											/>
											<Field.FieldLabel
												for={`review-${studentRosterMarker(participant.id)}`}
												class="min-h-11 items-center"
											>
												Inclure au démarrage
											</Field.FieldLabel>
										</Field.Field>
									{/if}
									{#if participant.status !== 'not_joined' || participant.connected}
										<span class="mt-1 block text-xs text-muted-foreground"
											>{participant.connected ? 'Connecté' : 'Déconnecté'}</span
										>{/if}{#if view.status !== 'lobby'}<span
											class="mt-1 block text-xs text-muted-foreground tabular-nums sm:hidden"
											>{participant.answeredCount} / {view.maxPoints} réponses</span
										><span class="mt-1 block text-xs text-muted-foreground tabular-nums md:hidden"
											>{view.status === 'closed'
												? `${participant.points ?? 'N/D'} / ${view.maxPoints} points`
												: quizTimeRemaining(participant.deadlineAt, serverNow, participant.status, view.status)}</span
										>{/if}</Table.Cell
								><Table.Cell
									><Badge
										class="max-w-28 whitespace-normal"
										variant={participant.status === 'active' ? 'default' : 'secondary'}
										>{quizParticipantLabels[participant.status]}</Badge
									>{#if participant.incidents.focus + participant.incidents.fullscreen > 0}<span
											class="mt-1 block text-xs text-muted-foreground"
											>{participant.incidents.focus + participant.incidents.fullscreen} signalement{participant
												.incidents.focus +
												participant.incidents.fullscreen >
											1
												? 's'
												: ''}</span
										>{/if}</Table.Cell
								>{#if view.status !== 'lobby'}<Table.Cell class="hidden text-right tabular-nums sm:table-cell"
										><span>{participant.answeredCount} / {view.maxPoints}</span>
										<div class="mt-2 ml-auto h-1.5 w-20 overflow-hidden rounded-control bg-muted" aria-hidden="true">
											<div
												class="h-full bg-primary"
												style:width={`${(100 * participant.answeredCount) / view.maxPoints}%`}
											></div>
										</div></Table.Cell
									><Table.Cell class="hidden text-right tabular-nums md:table-cell"
										>{view.status === 'closed'
											? `${participant.points ?? 'N/D'} / ${view.maxPoints}`
											: quizTimeRemaining(
													participant.deadlineAt,
													serverNow,
													participant.status,
													view.status
												)}</Table.Cell
									>{/if}<Table.Cell class="text-right"
									><Button
										variant="ghost"
										size="sm"
										aria-label={`Voir le détail de ${roomName(participant)}`}
										onclick={(event) => showDetail(participant.id, event.currentTarget)}
										><span class="sm:hidden">Détail</span><span class="hidden sm:inline">Voir le détail</span></Button
									></Table.Cell
								></Table.Row
							>{/each}
						{#if !filteredRoster.length}<Table.Row
								><Table.Cell
									colspan={view.status === 'lobby' ? 3 : 5}
									class="py-6 whitespace-normal text-muted-foreground"
									>{#if view.participants.length}
										<p>Aucun étudiant ne correspond aux filtres.</p>
										<Button variant="link" onclick={resetFilters}>Réinitialiser les filtres</Button>
									{:else}Aucun étudiant attendu. Vérifiez la liste de la classe.{/if}</Table.Cell
								></Table.Row
							>{/if}
					</Table.Body></Table.Root
				>
			</div>
		</div>
	</div>
</section>

<Sheet.Root bind:open={detailOpen}
	><Sheet.Content
		modal={!wideScreen.current}
		interactOutsideBehavior={wideScreen.current ? 'ignore' : 'close'}
		onCloseAutoFocus={(event) => {
			event.preventDefault();
			(detailTrigger?.isConnected ? detailTrigger : searchInput)?.focus();
		}}
		class="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-lg data-[side=right]:xl:rounded-xl data-[side=right]:xl:border"
		style={wideScreen.current
			? `top: ${inspectorTop}px; right: 1rem; bottom: auto; width: 24rem; height: auto; max-height: calc(100dvh - ${inspectorTop + 16}px);`
			: undefined}
		><Sheet.Header
			><Sheet.Title class="text-xl font-semibold">{selected ? roomName(selected) : 'Étudiant retiré'}</Sheet.Title
			><Sheet.Description
				>{selected
					? quizParticipantLabels[selected.status]
					: 'Cet étudiant ne fait plus partie de la salle.'}</Sheet.Description
			></Sheet.Header
		>
		{#if selected}<div class="flex flex-col gap-4 px-6 pb-6">
				{@render roomFeedback()}
				{#if view.status !== 'closed' && ['not_joined', 'lobby', 'awaiting_admission', 'active'].includes(selected.status)}
					<section class="grid gap-3" aria-label="Admission individuelle">
						<h3 class="font-semibold">Admission individuelle</h3>
						{#if personalAccess?.id === selected.id}
							<output class="font-mono text-lg font-semibold tracking-wider" aria-label="Code individuel"
								>{formatQuizAccessCode(personalAccess.code)}</output
							>
							<CopyButton
								value={personalLink(personalAccess.code)}
								label="Copier le lien individuel"
								variant="outline"
								failure="Copie impossible. Remettez le code affiché à cet étudiant."
							/>
						{:else}<Button
								variant="outline"
								disabled={loadingAccess === selected.id || busy}
								onclick={() => selected && revealAccess(selected.id)}
								>{loadingAccess === selected.id ? 'Chargement…' : 'Afficher le code individuel'}</Button
							>{/if}
						{#if selected.status === 'active' || selected.status === 'not_joined'}<Button
								size="sm"
								variant="ghost"
								disabled={busy}
								onclick={() => selected && issue({ type: 'replace_device', participantId: selected.id })}
								>{selected.status === 'active' ? 'Autoriser un nouvel appareil' : 'Remplacer le code perdu'}</Button
							>{/if}
					</section>
				{/if}
				<div class="flex flex-col gap-3">
					<p class="text-sm font-medium">Progression actuelle</p>
					<p class="text-sm text-muted-foreground">
						<strong class="text-lg font-semibold text-foreground tabular-nums"
							>{selected.answeredCount} / {view.maxPoints}</strong
						> réponses enregistrées
					</p>
					<div
						class="h-2 w-full overflow-hidden rounded-control bg-muted"
						role="progressbar"
						aria-valuemin={0}
						aria-valuemax={view.maxPoints}
						aria-valuenow={selected.answeredCount}
						aria-label="Réponses enregistrées"
					>
						<div
							class="h-full rounded-control bg-primary"
							style:width={`${(100 * selected.answeredCount) / view.maxPoints}%`}
						></div>
					</div>
				</div>
				<dl class="grid grid-cols-2 gap-5 text-sm">
					<div>
						<dt class="text-muted-foreground">Temps restant</dt>
						<dd class="mt-1 font-medium tabular-nums">
							{quizTimeRemaining(selected.deadlineAt, serverNow, selected.status, view.status)}
						</dd>
					</div>
					<div>
						<dt class="text-muted-foreground">Temps ajouté</dt>
						<dd class="mt-1 tabular-nums">{formatDurationSeconds(selected.extraSeconds)}</dd>
					</div>
					<div>
						<dt class="text-muted-foreground">Sorties de plein écran</dt>
						<dd class="mt-1 tabular-nums">{selected.incidents.fullscreen}</dd>
					</div>
					<div>
						<dt class="text-muted-foreground">Pertes de focus</dt>
						<dd class="mt-1 tabular-nums">{selected.incidents.focus}</dd>
					</div>
				</dl>
				<p class="text-xs leading-relaxed text-muted-foreground">
					Ces signalements indiquent un changement de fenêtre ou de plein écran. Ils ne prouvent pas, à eux seuls, une
					triche.
				</p>
				{#if view.status !== 'closed' && ['not_joined', 'lobby', 'awaiting_admission', 'active'].includes(selected.status)}<form
						method="POST"
						onsubmit={addTime}
						novalidate
						class="flex flex-col gap-2"
					>
						<Form.Field form={timeForm} name="seconds"
							><Form.Control
								>{#snippet children({ props })}<Form.Label>Temps supplémentaire</Form.Label><Input
										{...props}
										type="number"
										min={1}
										max={14400}
										step={1}
										bind:value={$timeData.seconds}
										onblur={() => timeForm.validate('seconds', { update: 'errors' })}
										disabled={busy}
									/>{/snippet}</Form.Control
							><Form.Description
								>En secondes. À ajouter : {formatDurationSeconds($timeData.seconds)}. Déjà accordé : {formatDurationSeconds(
									selected.extraSeconds
								)}.</Form.Description
							><Form.FieldErrors /></Form.Field
						><Button type="submit" class="w-full" disabled={busy}
							><Clock data-icon="inline-start" />Ajouter du temps</Button
						>
					</form>{/if}
				{#if view.status !== 'closed'}<Separator />{/if}
				<div class="flex flex-col items-start gap-3">
					{#if view.status === 'running' && selected.status === 'awaiting_admission'}<p
							class="text-sm text-muted-foreground"
						>
							L’étudiant reçoit le temps restant de la classe. Vous pouvez ensuite lui accorder un supplément.
						</p>
						<Button
							disabled={busy}
							onclick={() => selected && issue({ type: 'admit_late', participantId: selected.id })}
							>Admettre cet étudiant</Button
						>{/if}
					{#if selected.status === 'lobby' || selected.status === 'awaiting_admission'}<Button
							variant="outline"
							disabled={busy}
							onclick={() => selected && issue({ type: 'remove_lobby', participantId: selected.id })}
							>Libérer cette identité</Button
						>{/if}
					{#if view.status === 'running' && ['active', 'expired', 'submitted'].includes(selected.status)}<Button
							variant="destructive"
							disabled={busy}
							onclick={() => selected && issue({ type: 'interrupt', participantId: selected.id })}
							>Interrompre avec zéro</Button
						>{/if}
					{#if view.status === 'running'}<Button
							variant="outline"
							disabled={busy}
							onclick={() => selected && issue({ type: 'remove_expected', participantId: selected.id })}
							>Retirer de la liste attendue</Button
						>{/if}
				</div>
			</div>{/if}
	</Sheet.Content></Sheet.Root
>

<AlertDialog.Root bind:open={confirmOpen}
	><AlertDialog.Content
		class={confirmCommand?.type === 'close'
			? 'w-[calc(100%-1rem)] min-w-0 grid-rows-[auto_minmax(8rem,1fr)_auto] gap-3 p-4 sm:p-6 data-[size=default]:sm:max-w-2xl'
			: 'max-h-[calc(100dvh-2rem)] overflow-y-auto wrap-anywhere'}
		onOpenAutoFocus={async (event) => {
			event.preventDefault();
			await tick();
			if (confirmOpen) cancelButton?.focus();
		}}
		><AlertDialog.Header
			><AlertDialog.Title
				>{confirmCommand?.type === 'abandon_lobby'
					? 'Abandonner la salle « ' + view.title + ' » ?'
					: confirmCommand?.type === 'close'
						? 'Clôturer « ' + view.title + ' » ?'
						: confirmCommand?.type === 'interrupt'
							? 'Interrompre ' + decisionName + ' avec zéro point ?'
							: confirmCommand?.type === 'remove_lobby'
								? 'Libérer l’accès de ' + decisionName + ' ?'
								: confirmCommand?.type === 'replace_device'
									? 'Remplacer l’accès de ' + decisionName + ' ?'
									: 'Retirer ' + decisionName + ' de la salle ?'}</AlertDialog.Title
			>
			<AlertDialog.Description
				>{confirmCommand?.type === 'abandon_lobby'
					? 'Les codes de cette salle seront désactivés. Aucune note ni absence ne sera enregistrée.'
					: confirmCommand?.type === 'close'
						? 'Arrêter le quiz et transférer les notes de ' + classLabel + '.'
						: confirmCommand?.type === 'interrupt'
							? decisionName + ' recevra zéro pour cette tentative à la clôture.'
							: confirmCommand?.type === 'remove_lobby'
								? 'L’ancien code et l’accès actuel seront révoqués. Remettez un nouveau code à ' +
									decisionName +
									' pour rejoindre la salle.'
								: confirmCommand?.type === 'replace_device'
									? 'L’ancien code et l’appareil précédent perdront leur accès. Remettez le nouveau code à ' +
										decisionName +
										'. Les réponses confirmées et le temps restant seront conservés.'
									: decisionName +
										' sortira de la cohorte à noter. Aucun zéro d’absence ne sera créé.'}</AlertDialog.Description
			>
		</AlertDialog.Header>
		{#if confirmCommand?.type === 'close'}
			<div class="min-h-0 min-w-0 space-y-3 overflow-y-auto overscroll-contain pr-1 text-sm">
				<p class="tabular-nums">
					{completedCount}/{view.participants.length} terminé{completedCount > 1 ? 's' : ''} · {activeCount} en cours
					{#if disconnectedCount}
						({disconnectedCount} hors ligne){/if}
					{#if interruptedCount}{` · ${interruptedCount} interrompu${interruptedCount > 1 ? 's' : ''}`}{/if}
				</p>
				{#if activeCount}<p class="font-medium">Seules les réponses enregistrées comptent.</p>{/if}
				{#if connection !== 'live'}<p role="alert">
						Suivi en direct interrompu. Si la salle a changé, Campus vous demandera de revoir le bilan avant de
						clôturer.
					</p>{/if}
				{#if closingRows.length}
					<p class="text-muted-foreground">En cas de report, la note reste inchangée et le corrigé reste privé.</p>
					<ul class="divide-y border-y">
						{#each closingRows as participant (participant.id)}
							{@const blank = quizCloseReason(participant) === 'blank'}
							<li class="grid min-w-0 items-center gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_16rem] sm:gap-3">
								<label for={'decision-' + participant.id}>
									<span class="block font-medium">{roomName(participant)}</span>
									<span class="text-muted-foreground"
										>{blank
											? 'Copie vide non remise'
											: participant.status === 'not_joined'
												? 'Aucun accès actif'
												: 'En attente d’admission'}{participant.connected ? ' · connecté' : ''}</span
									>
								</label>
								<NativeSelect.Root
									id={'decision-' + participant.id}
									bind:value={choices[participant.id]}
									class="w-full min-w-0 [&_select]:min-h-11 [&_select]:border-border"
								>
									<NativeSelect.Option value="">Choisir…</NativeSelect.Option>
									<NativeSelect.Option value="defer">Reporter sans note</NativeSelect.Option>
									<NativeSelect.Option value={blank ? 'blank' : 'absence'}
										>{blank ? 'Noter la copie vide · 0' : 'Confirmer l’absence · 0'}</NativeSelect.Option
									>
								</NativeSelect.Root>
							</li>
						{/each}
					</ul>
					{#if unclaimed.length > 1}
						<Button
							variant="outline"
							type="button"
							class="h-auto min-h-11 w-full whitespace-normal"
							onclick={() => {
								for (const person of unclaimed) choices[person.id] = 'absence';
							}}>Confirmer les {unclaimed.length} absences sans accès actif · 0</Button
						>
					{/if}
				{/if}
			</div>
		{/if}
		<AlertDialog.Footer
			class={confirmCommand?.type === 'close' ? 'max-sm:grid max-sm:grid-cols-2 max-sm:[&_button]:px-2' : ''}
		>
			{#if confirmCommand?.type === 'close' && closingRows.length}<p
					class="self-center text-sm tabular-nums max-sm:col-span-2 max-sm:text-center sm:mr-auto"
					role="status"
				>
					{remainingChoices
						? `${remainingChoices} décision${remainingChoices > 1 ? 's' : ''} en attente`
						: `${plannedDeferrals} report${plannedDeferrals > 1 ? 's' : ''} · ${confirmedZeros} zéro${confirmedZeros > 1 ? 's' : ''} confirmé${confirmedZeros > 1 ? 's' : ''}`}
				</p>{/if}
			<AlertDialog.Cancel bind:ref={cancelButton}
				>{confirmCommand?.type === 'close' ? 'Revenir à la salle' : 'Annuler'}</AlertDialog.Cancel
			><AlertDialog.Action
				variant={confirmCommand?.type === 'abandon_lobby' ? 'destructive' : 'default'}
				disabled={confirmCommand?.type === 'abandon_lobby'
					? abandonDisabled
					: busy || (confirmCommand?.type === 'close' && closeDisabled)}
				onclick={() => {
					if (!confirmCommand || (confirmCommand.type === 'abandon_lobby' ? abandonDisabled : busy)) return;
					if (confirmCommand.type === 'close' && closeDisabled) return;
					const command =
						confirmCommand.type === 'close'
							? { ...confirmCommand, review: { revision: view.revision, decisions } }
							: confirmCommand;
					confirmOpen = false;
					confirmCommand = null;
					void execute(command);
				}}>{confirmCommand && confirmationLabels[confirmCommand.type]}</AlertDialog.Action
			></AlertDialog.Footer
		></AlertDialog.Content
	></AlertDialog.Root
>

<Sheet.Root bind:open={retakeOpen}
	><Sheet.Content class="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
		><Sheet.Header
			><Sheet.Title>Nouvelle salle</Sheet.Title><Sheet.Description
				>Convoquez les étudiants dont le passage a été reporté, les absents ou les nouveaux inscrits. Les notes acquises
				sont conservées.</Sheet.Description
			></Sheet.Header
		>
		<form
			method="POST"
			class="space-y-5 px-4 pb-6"
			use:retakeTransport.enhance
			onsubmit={retakeTransport.handleSubmit(createRetake)}
			novalidate
		>
			{@render roomFeedback()}
			{#if candidatesLoading}<p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
					<Spinner />Chargement des étudiants…
				</p>{:else if candidatesError}<Alert.Root variant="destructive" role="alert">
					<CircleAlert /><Alert.Title>Liste indisponible</Alert.Title><Alert.Description>
						<p>{candidatesError}</p>
						<Button variant="outline" type="button" onclick={showNewRoom}>Réessayer</Button>
					</Alert.Description>
				</Alert.Root>{:else if !candidates.length}<p role="status" class="text-sm text-muted-foreground">
					Aucun étudiant à convoquer pour ce quiz. Les notes déjà obtenues sont conservées.
				</p>{/if}
			<Form.Fieldset form={retakeForm} name="participantIds"
				><Form.Legend>Étudiants à convoquer</Form.Legend>
				{#each ['deferred', 'ungraded', 'absence'] as kind (kind)}
					{@const entries = candidates.filter((entry) => entry.kind === kind)}
					{#if entries.length && !candidatesLoading && !candidatesError}<Field.FieldSet class="gap-2">
							<Field.FieldLegend variant="label">
								{kind === 'deferred' ? 'Passages reportés' : kind === 'ungraded' ? 'Sans note' : 'Absents à rattraper'} ·
								{entries.length}
							</Field.FieldLegend>
							<Field.FieldGroup class="gap-2">
								{#each entries as participant (participant.id)}<Field.Field
										orientation="horizontal"
										data-invalid={$retakeAllErrors.length > 0 || undefined}
										data-disabled={pending || !!retakeInput || undefined}
										><Checkbox
											id={`retake-${participant.id}`}
											aria-invalid={$retakeAllErrors.length > 0 || undefined}
											aria-describedby="retake-participant-errors"
											disabled={pending || !!retakeInput}
											checked={$retakeData.participantIds.includes(participant.id)}
											onCheckedChange={(checked) => {
												$retakeData.participantIds = checked
													? [...$retakeData.participantIds, participant.id]
													: $retakeData.participantIds.filter((id) => id !== participant.id);
												void retakeForm.validateForm({ update: true, focusOnError: false });
											}}
										/><Field.FieldLabel class="min-h-11 items-center wrap-anywhere" for={`retake-${participant.id}`}
											>{participant.name} · repère {studentRosterMarker(participant.id)}</Field.FieldLabel
										></Field.Field
									>{/each}
							</Field.FieldGroup>
						</Field.FieldSet>{/if}
				{/each}
				<Form.FieldErrors id="retake-participant-errors" /></Form.Fieldset
			>{#if candidates.length && !candidatesLoading && !candidatesError}
				<p role="status" class="text-sm tabular-nums">
					{$retakeData.participantIds.length} étudiant{$retakeData.participantIds.length > 1 ? 's' : ''} à convoquer
				</p>
			{/if}<Button type="submit" disabled={pending || candidatesLoading || !!candidatesError || !candidates.length}
				>{#if pending}<Spinner data-icon="inline-start" />{/if}{retakeInput
					? 'Réessayer la création de cette salle'
					: 'Créer la salle'}</Button
			>
		</form></Sheet.Content
	></Sheet.Root
>

{#snippet roomFeedback()}
	{#if errorMessage}<Alert.Root variant="destructive" role="alert"
			><CircleAlert /><Alert.Title>Action à vérifier</Alert.Title><Alert.Description
				><p>{errorMessage}</p>
				<div class="mt-3 flex flex-wrap gap-2">
					{#if pendingCommand}<Button
							variant="outline"
							disabled={pending}
							onclick={() => pendingCommand && execute(pendingCommand)}
							>{#if pending}<Spinner data-icon="inline-start" />{/if}Réessayer la même décision</Button
						>{:else if blocked}<Button variant="outline" disabled={refreshing} onclick={refresh}
							>Actualiser l’état de la salle</Button
						>{/if}
				</div></Alert.Description
			></Alert.Root
		>{/if}
{/snippet}

{#snippet roomClock()}
	{#if view.status === 'running'}
		<span class="text-xl font-semibold tabular-nums" aria-label="Temps restant maximal"
			>{quizTimeRemaining(maxDeadline || null, serverNow, 'active', view.status)}</span
		>
	{/if}
{/snippet}

{#snippet primaryAction()}
	{#if view.status === 'lobby'}
		<div class="room-selection">
			<p role="status" id="start-selection" class="text-sm font-medium tabular-nums">
				{startReview.participantIds.length} étudiant{startReview.participantIds.length > 1 ? 's' : ''} au départ{hiddenParticipants
					? ` · ${hiddenParticipants} hors filtre`
					: ''}
			</p>
			<Button
				aria-describedby="start-selection"
				disabled={busy || startReview.participantIds.length === 0}
				onclick={() => issue({ type: 'start', review: startReview })}
				><Play data-icon="inline-start" />Démarrer avec ces étudiants</Button
			>
		</div>
		<Button variant="outline" disabled={abandonDisabled} onclick={() => issue({ type: 'abandon_lobby' })}>
			Abandonner la salle
		</Button>
	{:else if view.status === 'running'}
		<Button disabled={busy} onclick={() => issue({ type: 'close' })}>Clôturer le quiz</Button>
	{:else if abandonmentPending}
		<Button variant="outline" disabled={abandonDisabled} onclick={() => issue({ type: 'abandon_lobby' })}>
			Terminer la fermeture de la salle
		</Button>
	{:else}<Badge variant="secondary">{abandoned ? 'Salle abandonnée' : 'Quiz clôturé'}</Badge>{/if}
{/snippet}

{#snippet roomProgress()}
	{#if initializationPending}
		<span>Cette salle n’a pas pu être ouverte. Abandonnez-la pour pouvoir ouvrir une nouvelle salle.</span>
	{:else if abandoned}
		<span>Quiz arrêté avant le départ</span>
	{:else if view.status === 'closed'}
		<span role="status" aria-label="Bilan du quiz">
			{completedCount} copie{completedCount > 1 ? 's' : ''} terminée{completedCount > 1 ? 's' : ''} ·
			{absentCount}
			absent{absentCount > 1
				? 's'
				: ''}{#if deferredCount}{` · ${deferredCount} report${deferredCount > 1 ? 's' : ''}`}{/if}{#if interruptedCount}{` · ${interruptedCount} tentative${interruptedCount > 1 ? 's' : ''} interrompue${interruptedCount > 1 ? 's' : ''}`}{/if}
		</span>
	{:else}
		{view.status === 'lobby'
			? `${readyCount} prêt${readyCount > 1 ? 's' : ''}`
			: `${completedCount} copie${completedCount > 1 ? 's' : ''} terminée${completedCount > 1 ? 's' : ''}`}
		sur {view.participants.length} · {view.maxPoints} question{view.maxPoints > 1 ? 's' : ''} · {connection === 'live'
			? 'En direct'
			: connection === 'connecting'
				? 'Connexion…'
				: 'Direct interrompu'}
	{/if}
{/snippet}

<style>
	.quiz-room {
		container: quiz-room / inline-size;
		max-width: 96rem;
		margin: auto;
		padding-bottom: 2rem;
		display: grid;
		gap: 1.2rem;
	}
	.room-toolbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1.5rem;
		padding: 0.6rem 0;
		background: var(--background);
		border-bottom: 1px solid var(--border);
		z-index: 15;
		min-width: 0;
	}
	.room-title {
		min-width: 0;
	}
	.room-title a {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-height: 2.75rem;
		color: var(--muted-foreground);
		font-size: 0.85rem;
	}
	.room-title a:hover {
		text-decoration: underline;
	}
	.room-title a :global(svg) {
		width: 1rem;
		height: 1rem;
	}
	.room-title h1 {
		font: 635 1.75rem/1.15 var(--font-reading);
		letter-spacing: -0.03em;
		overflow-wrap: anywhere;
		margin: 0.22rem 0;
	}
	.room-title p {
		font-size: 0.88rem;
		color: var(--muted-foreground);
	}
	.room-live-actions,
	.student-links {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.65rem;
	}
	.room-live-actions {
		align-items: flex-end;
		justify-content: flex-end;
		min-width: 0;
		flex-shrink: 0;
		max-width: 100%;
	}
	.room-selection {
		min-width: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 0.4rem;
	}

	.student-links :global([role='alert']),
	.student-links :global([readonly]) {
		order: 1;
	}

	.student-links {
		gap: 0.5rem;
	}
	.room-live-actions :global([aria-label='Temps restant maximal']) {
		font-size: clamp(1.45rem, 2.4vw, 2.1rem);
		font-variant-numeric: tabular-nums;
	}
	.room-desk {
		display: grid;
		grid-template-columns: clamp(13rem, 20vw, 20rem) minmax(0, 1fr);
		align-items: start;
		gap: clamp(1rem, 2vw, 2rem);
	}
	.room-context {
		padding-block: 0.2rem;
		display: grid;
		gap: 1rem;
		align-content: start;
		min-width: 0;
	}
	.room-context h2,
	.room-roster h2 {
		font-size: 1.03rem;
		font-weight: 650;
	}
	.stage-progress {
		font-size: 1rem;
		line-height: 1.45;
		font-weight: 560;
		font-variant-numeric: tabular-nums;
	}
	.privacy-detail summary {
		font-size: 0.87rem;
		font-weight: 600;
		cursor: pointer;
		min-height: 2.75rem;
		align-content: center;
	}
	.room-roster:not([hidden]) {
		display: grid;
		gap: 1rem;
		min-width: 0;
	}
	@container quiz-room (min-width: 22rem) {
		.room-filters {
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: end;
		}
	}
	@container quiz-room (min-width: 63rem) {
		.room-roster:not([hidden]) {
			grid-template-columns: auto minmax(0, 1fr);
			align-items: end;
		}
		.room-roster > h2 {
			padding-bottom: 0.6rem;
		}
		.room-roster > :not(h2, .room-filters) {
			grid-column: 1 / -1;
		}
	}
	.room-table {
		min-width: 0;
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius-panel);
		overflow: hidden;
	}
	.room-table :global(thead) {
		background: var(--muted);
	}
	.room-table :global(tbody tr) {
		background: transparent;
	}
	@container quiz-room (min-width: 56.01rem) {
		@media (min-height: 38rem) {
			.room-table :global([data-slot='table-container']) {
				max-height: max(15rem, calc(100dvh - 23rem));
				overflow: auto;
				scrollbar-gutter: stable;
				scroll-padding-block-start: 3rem;
			}
			.room-table :global(thead) {
				position: sticky;
				top: 0;
				z-index: 1;
			}
		}
	}
	@media (min-width: 80rem) and (min-height: 38rem) {
		.room-toolbar {
			position: sticky;
			top: var(--workspace-band-height, 3.5rem);
		}
	}
	@container quiz-room (max-width: 56rem) {
		.room-live-actions {
			flex-shrink: 1;
		}
		.room-desk {
			grid-template-columns: minmax(0, 1fr);
			gap: 1.45rem;
		}
		.room-context {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 0.5rem 1.4rem;
			padding: 0 0 0.5rem;
		}
		.room-context h2,
		.stage-progress {
			grid-column: 1;
		}
		.student-links {
			grid-row: 1 / span 2;
			grid-column: 2;
			justify-content: flex-end;
		}
		.room-context > div:not(.stage-progress, .student-links) {
			grid-column: 1/-1;
		}
	}
	@container quiz-room (max-width: 40rem) {
		.room-toolbar {
			align-items: flex-start;
			flex-direction: column;
			gap: 0.7rem;
		}
		.room-live-actions {
			width: 100%;
			justify-content: flex-start;
		}
		.room-selection,
		.room-selection :global(button),
		.room-live-actions > :global(button) {
			width: 100%;
		}
		.room-selection {
			justify-items: stretch;
		}
		.room-context {
			gap: 0.6rem;
		}
		.student-links :global(:is(button, a)) {
			width: 100%;
		}
		.student-links :global([role='alert']),
		.student-links :global([readonly]) {
			grid-column: 1/-1;
		}
		.room-table :global(:is(td, th)) {
			padding-inline: 0.45rem;
			white-space: normal;
			overflow-wrap: anywhere;
		}
		.room-table :global(button) {
			overflow-wrap: anywhere;
		}
		.room-table :global(td:last-child) {
			width: 1%;
		}
		.room-table :global(td:last-child button) {
			white-space: nowrap;
		}
		.room-table :global(td:nth-child(2)) {
			max-width: 6.5rem;
		}

		.room-context {
			grid-template-columns: minmax(0, 1fr);
		}
		.student-links {
			grid-column: 1;
			grid-row: auto;
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(3.35rem, 1fr));
		}
		.room-context h2,
		.room-roster h2 {
			line-height: 1.3;
		}
	}
</style>
