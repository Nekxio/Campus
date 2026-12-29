<script lang="ts">
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { PracticeQuestion } from '#lib/domain/pedagogy.js';

	let { questions }: { questions: PracticeQuestion[] } = $props();
	let index = $state(0);
	let correct = $state(0);
	let answers = $state<string[]>([]);
	let chosen = $state('');
	let prompt = $state<HTMLHeadingElement>();
	const question = $derived(questions[index]);
	const last = $derived(index === questions.length - 1);
	async function start(next: number) {
		index = next;
		if (!next) correct = 0;
		chosen = '';
		const { answer, alternatives } = questions[next];
		const options = [...alternatives];
		options.splice(Math.floor(Math.random() * (options.length + 1)), 0, answer);
		answers = options;
		await tick();
		prompt?.focus();
	}
	function select(answer: string) {
		if (chosen) return;
		chosen = answer;
		if (chosen === question.answer) correct++;
	}
</script>

<section class="exercise-block min-w-0 space-y-3" aria-label="Quiz d’entraînement">
	<h4 class="item-title">Quiz d’entraînement</h4>
	{#if !answers.length}
		<p class="text-sm text-muted-foreground">
			{questions.length} question{questions.length > 1 ? 's' : ''} · Essais illimités. Vos résultats restent sur cette page
			et ne sont pas transmis.
		</p>
		<Button type="button" class="min-h-11" onclick={() => start(0)}>Commencer l’entraînement</Button>
	{:else}
		<h5 bind:this={prompt} tabindex="-1" class="font-medium wrap-anywhere whitespace-pre-line">
			{index + 1} / {questions.length} · {question.prompt}
		</h5>
		<div class="grid gap-2">
			{#each answers as answer (answer)}
				<Button
					type="button"
					variant={chosen === answer ? 'secondary' : 'outline'}
					aria-pressed={chosen === answer}
					aria-disabled={!!chosen}
					class="h-auto min-h-11 justify-start gap-2 py-2 text-left wrap-anywhere whitespace-normal aria-disabled:opacity-100"
					onclick={() => select(answer)}
				>
					<span>{answer}</span>
					{#if chosen === answer}<span class="ml-auto shrink-0 text-xs font-medium">Votre choix</span>{/if}
				</Button>
			{/each}
		</div>
		<div role="status" class="space-y-2 wrap-anywhere">
			{#if chosen}
				<p class="font-semibold">
					{chosen === question.answer ? 'Bonne réponse !' : `Réponse attendue · ${question.answer}`}
				</p>
				<p class="whitespace-pre-line">{question.explanation}</p>
				{#if last}<p class="font-medium">
						{correct} bonne{correct > 1 ? 's' : ''} réponse{correct > 1 ? 's' : ''} sur {questions.length}
					</p>{/if}
			{/if}
		</div>
		{#if chosen}<Button type="button" class="min-h-11" onclick={() => start(last ? 0 : index + 1)}
				>{last ? 'Recommencer' : 'Question suivante'}</Button
			>{/if}
	{/if}
</section>
