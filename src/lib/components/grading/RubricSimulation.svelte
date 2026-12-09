<script lang="ts">
	import { onMount } from 'svelte';
	import { formatMark } from '#lib/domain/grade-calculation.js';
	import type { RubricDraft } from '#lib/domain/grading.js';
	import { sectionWeightLabel } from '#lib/domain/grade-export.js';
	import { simulateRubric } from '#lib/grading/rubric-simulation.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	let { rubric, valid, scoreRanges }: { rubric: RubricDraft; valid: boolean; scoreRanges: Record<string, number> } =
		$props();
	let points = $state<Record<string, number | undefined>>({});
	let hydrated = $state(false);
	onMount(() => {
		hydrated = true;
	});
	const calculation = $derived(simulateRubric(rubric, points));
	const incompatible = $derived(
		rubric.assessments.flatMap((assessment) =>
			assessment.lines
				.filter((line) => scoreRanges[line.id] > line.maxPoints)
				.map(
					(line) =>
						`${assessment.title} · ${line.label} : ${scoreRanges[line.id]} points déjà saisis pour un maximum de ${line.maxPoints}.`
				)
		)
	);
</script>

<div class="mt-4 border-t pt-3">
	<Sheet.Root>
		<Sheet.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" disabled={!hydrated} class="h-auto min-h-11 max-w-full text-wrap"
					>Simuler un résultat</Button
				>
			{/snippet}
		</Sheet.Trigger>
		<Sheet.Content
			class="min-h-0 gap-0 overflow-hidden data-[side=right]:h-dvh data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
		>
			<Sheet.Header class="shrink-0 pr-16">
				<Sheet.Title>Simuler un résultat</Sheet.Title>
				<Sheet.Description
					>Essayez des points fictifs avec le barème en cours de modification. Les notes des étudiants sont conservées.</Sheet.Description
				>
			</Sheet.Header>
			<div class="grid min-h-0 min-w-0 gap-4 overflow-y-auto overscroll-contain px-6 pb-6">
				{#if incompatible.length}<div role="status" class="grid gap-1 text-sm wrap-anywhere">
						<strong>Points existants à revoir</strong>
						<ul class="list-disc ps-4">
							{#each incompatible as warning (warning)}<li>{warning}</li>{/each}
						</ul>
					</div>{/if}
				{#if valid && rubric.results.length}
					{#each rubric.assessments as assessment (assessment.id)}
						<details class="min-w-0">
							<summary class="cursor-pointer py-2 text-sm font-medium wrap-anywhere"
								>{assessment.title} · {assessment.purpose === 'formative'
									? 'Formatif'
									: calculation.assessments[assessment.id].mark === null
										? 'À compléter'
										: formatMark(calculation.assessments[assessment.id].mark) + ' /20'}</summary
							>
							<p class="mb-2 text-sm text-muted-foreground">
								{sectionWeightLabel(assessment, rubric.results, rubric.assessments)}
							</p>
							<div class="grid gap-3 sm:grid-cols-2">
								{#each assessment.lines as line (line.id)}
									<div class="grid min-w-0 gap-1.5">
										<Label class="block wrap-anywhere" for={'simulation-' + line.id}
											>{line.label} (sur {line.maxPoints})</Label
										>
										<Input
											form="rubric-simulation-inputs"
											id={'simulation-' + line.id}
											type="number"
											step={1}
											min={0}
											max={line.maxPoints}
											value={points[line.id]}
											oninput={(event) => {
												points[line.id] =
													event.currentTarget.value === '' ? undefined : event.currentTarget.valueAsNumber;
											}}
										/>
									</div>
								{/each}
							</div>
						</details>
					{/each}
					<dl aria-live="polite" class="grid gap-2 rounded-control bg-muted p-3">
						{#each rubric.results as result (result.id)}
							<div class="flex flex-wrap justify-between gap-2">
								<dt class="min-w-0 wrap-anywhere">{result.title}</dt>
								<dd class="font-semibold tabular-nums">
									{calculation.results[result.id].state === 'ready'
										? formatMark(calculation.results[result.id].mark) + ' /20'
										: calculation.results[result.id].state === 'invalid'
											? 'Points à corriger'
											: 'Points manquants'}
								</dd>
							</div>
						{/each}
					</dl>
				{:else}<p class="text-sm">Complétez le barème et définissez un résultat pour simuler sa note.</p>{/if}
			</div>
		</Sheet.Content>
	</Sheet.Root>
</div>
