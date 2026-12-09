<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import { Button } from '#lib/components/ui/button/index.js';
	import { readPublicQuizzes, type PublicQuizList } from '#lib/quizzes/student-client.js';
	import { formatDurationSeconds } from '#lib/teaching/duration.js';
	let {
		contextId,
		idPrefix,
		active,
		lessons = []
	}: { contextId: string; idPrefix: string; active: boolean; lessons?: { id: string; label: string }[] } = $props();
	let quizzes = $state.raw<PublicQuizList>([]);
	let loading = $state(true);
	let problem = $state('');
	let refreshing = $state(false);
	let disposed = false;
	let visibilityState = $state<DocumentVisibilityState>('hidden');
	const canRefresh = $derived(active && visibilityState === 'visible');
	const liveInterval = 20_000;
	const waitingIntervals = [20_000, 30_000, 45_000];
	const idleIntervals = [30_000, 45_000, 60_000];
	const retryIntervals = [30_000, 60_000, 120_000];
	let polling: ReturnType<typeof setTimeout> | undefined;
	let lastListing: string | undefined;
	let unchangedReads = 0;
	let failedReads = 0;

	const backoff = (intervals: number[], attempt: number) => {
		const interval = intervals[Math.min(attempt, intervals.length - 1)];
		return Math.round(interval * (1 - 0.1 * Math.random()));
	};
	const stopPolling = () => {
		clearTimeout(polling);
		polling = undefined;
	};
	const refresh = async () => {
		if (!canRefresh || refreshing || disposed) return;
		stopPolling();
		refreshing = true;
		let nextDelay = liveInterval;
		try {
			const loaded = await readPublicQuizzes(`/api/quizzes/${contextId}`);
			if (disposed) return;
			const listing = JSON.stringify(loaded);
			unchangedReads = listing === lastListing ? unchangedReads + 1 : 0;
			lastListing = listing;
			failedReads = 0;
			quizzes = loaded;
			problem = '';

			if (!loaded.some(({ status }) => status === 'lobby' || status === 'running')) {
				const intervals = loaded.some(({ status }) => status === 'locked') ? waitingIntervals : idleIntervals;
				nextDelay = backoff(intervals, unchangedReads);
			}
		} catch {
			if (disposed) return;
			lastListing = undefined;
			unchangedReads = 0;
			nextDelay = backoff(retryIntervals, failedReads);
			failedReads += 1;
			quizzes = [];
			problem = 'Les salles de quiz sont indisponibles pour le moment.';
		} finally {
			if (!disposed) {
				loading = false;
				refreshing = false;
				if (canRefresh) polling = setTimeout(() => void refresh(), nextDelay);
			}
		}
	};
	$effect(() => {
		if (!canRefresh) return;
		void untrack(refresh);
		return stopPolling;
	});
	onDestroy(() => {
		disposed = true;
	});
</script>

<svelte:document bind:visibilityState />

<section
	id={`${idPrefix}-quiz`}
	tabindex="-1"
	aria-labelledby={`${idPrefix}-quiz-title`}
	class="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
>
	<div class="mb-5 flex flex-wrap items-start justify-between gap-3">
		<h2
			id={`${idPrefix}-quiz-title`}
			tabindex="-1"
			class="flex items-start gap-3 text-xl leading-[1.333] font-semibold"
		>
			Quiz en classe
		</h2>
		<Button variant="ghost" class="min-h-11" onclick={refresh} disabled={refreshing}
			><RefreshCwIcon data-icon="inline-start" aria-hidden="true" />{refreshing
				? 'Actualisation…'
				: 'Actualiser les salles'}</Button
		>
	</div>
	{#if loading}<p role="status" class="text-sm text-muted-foreground">
			Recherche des salles ouvertes…
		</p>{:else if problem}<p role="status" class="text-sm text-muted-foreground">
			{problem} Réessayez avec « Actualiser les salles ».
		</p>{:else if quizzes.length === 0}<p class="text-sm text-muted-foreground">
			Aucun quiz disponible pour le moment.
		</p>{:else}<ul class="public-room-list">
			{#each quizzes as quiz (quiz.id)}{@const lesson = lessons.find(
					(entry) => entry.id === quiz.lessonId
				)}{@const isWaiting =
					quiz.status !== 'lobby' && quiz.status !== 'running' && quiz.status !== 'closed'}{@const isAvailable =
					Boolean(quiz.runId && (quiz.status === 'lobby' || quiz.status === 'running'))}
				<li>
					<div>
						<h3>{quiz.title}</h3>
						<p class="text-sm text-muted-foreground">
							{formatDurationSeconds(quiz.durationSeconds)}{#if lesson}
								· {lesson.label}{/if}
						</p>
					</div>
					<span class="room-availability" data-open={isAvailable}>
						{isWaiting
							? 'En attente d’ouverture'
							: quiz.status === 'lobby'
								? 'Salle ouverte'
								: quiz.status === 'running'
									? 'En cours'
									: 'Terminé'}
					</span>
					{#if isAvailable && quiz.runId}<Button
							href={resolve('/modules/[contextId]/quiz/[runId]', { contextId, runId: quiz.runId })}
						>
							Rejoindre<ArrowRightIcon data-icon="inline-end" aria-hidden="true" /><span class="sr-only">
								{quiz.title}</span
							></Button
						>{/if}
				</li>{/each}
		</ul>{/if}
</section>

<style>
	.public-room-list {
		border-top: 1px solid var(--workspace-divider);
	}
	.public-room-list li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		gap: 0.8rem 1.2rem;
		align-items: center;
		padding: 1rem 0;
		border-bottom: 1px solid var(--border);
	}
	.public-room-list h3 {
		font-weight: 630;
		overflow-wrap: anywhere;
	}
	.room-availability {
		font-size: 0.875rem;
		color: var(--muted-foreground);
	}
	.room-availability[data-open='true'] {
		color: var(--foreground);
		font-weight: 650;
	}
	@media (max-width: 38rem) {
		.public-room-list li {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.public-room-list li div {
			grid-column: 1/-1;
		}
		.public-room-list li :global(a) {
			justify-self: end;
		}
	}
</style>
