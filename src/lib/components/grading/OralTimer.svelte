<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import TimerIcon from '@lucide/svelte/icons/timer';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';

	let { durationMinutes }: { durationMinutes?: number } = $props();
	let duration = $state<number | undefined>(untrack(() => durationMinutes));
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	let runningSince = $state<number | null>(null);
	let accumulated = $state(0);
	let current = $state(0);
	let started = $state(false);
	let interval: ReturnType<typeof setInterval> | undefined;
	const elapsed = $derived(
		Math.floor((accumulated + (runningSince === null ? 0 : Math.max(0, current - runningSince))) / 1000)
	);
	const invalidDuration = $derived(
		duration !== undefined && (!Number.isInteger(duration) || duration < 1 || duration > 1440)
	);
	const remaining = $derived(duration !== undefined && !invalidDuration ? duration * 60 - elapsed : null);
	const display = (seconds: number) =>
		`${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
	const toggle = () => {
		current = Date.now();
		if (runningSince !== null) {
			accumulated += Math.max(0, current - runningSince);
			runningSince = null;
			clearInterval(interval);
			return;
		}
		runningSince = current;
		started = true;
		interval = setInterval(() => {
			current = Date.now();
		}, 250);
	};
	onDestroy(() => clearInterval(interval));
</script>

<section aria-labelledby="oral-timer-heading" class="timer flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
	<div>
		<h3 id="oral-timer-heading" class="flex items-center gap-1.5 text-sm font-medium">
			<TimerIcon class="size-4" aria-hidden="true" />Chronomètre
		</h3>
		<div class="flex flex-wrap items-baseline gap-2" role="timer" aria-live="off" aria-label="Temps du passage">
			<span class="elapsed tabular-nums"><span class="sr-only">Temps écoulé </span>{display(elapsed)}</span>
			{#if remaining !== null}<span class="text-sm text-muted-foreground tabular-nums"
					>{remaining < 0 ? 'Dépassement' : 'Temps restant'} {display(Math.abs(remaining))}</span
				>{/if}
		</div>
	</div>
	<Button
		type="button"
		variant="outline"
		class="h-auto min-h-11 max-w-full grow basis-36 whitespace-normal"
		disabled={!ready}
		onclick={toggle}
	>
		{runningSince !== null ? 'Mettre en pause' : started ? 'Reprendre' : 'Démarrer'}
	</Button>
	<details class="min-w-0 text-sm">
		<summary
			class="cursor-pointer rounded-control py-2 text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
			>Durée indicative</summary
		>
		<div class="flex flex-wrap items-center gap-2 pb-2">
			<Label for="oral-duration">Minutes</Label>
			<Input
				id="oral-duration"
				type="number"
				min="1"
				max="1440"
				step="1"
				disabled={!ready}
				aria-invalid={invalidDuration || undefined}
				aria-describedby={invalidDuration ? 'oral-duration-error' : undefined}
				bind:value={duration}
				class="h-11 w-20 text-base"
			/>
		</div>
		{#if invalidDuration}<p id="oral-duration-error" class="text-sm text-destructive">
				Saisissez un nombre entier de 1 à 1 440 minutes.
			</p>{/if}
	</details>
</section>

<style>
	.elapsed {
		font-size: clamp(2rem, 3.8vw, 3.8rem);
		line-height: 1.12;
		letter-spacing: -0.035em;
		font-weight: 570;
	}
	.timer {
		gap: 0.4rem 1rem;
	}
	.timer details {
		flex-basis: 100%;
	}
	.timer summary {
		min-height: 2.75rem;
		align-content: center;
	}
	.timer [role='timer'] {
		align-items: baseline;
	}
</style>
