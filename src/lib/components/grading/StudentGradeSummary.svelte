<script lang="ts">
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { Button } from '#lib/components/ui/button/index.js';
	import {
		assessmentStatusLabels,
		type CorrectionRecord,
		type RubricAssessment,
		type RubricData,
		type StudentGrading
	} from '#lib/domain/grading.js';
	import { formatMark, type CalculatedGrade, type calculateStudent } from '#lib/domain/grade-calculation.js';
	import type { ResolvedPathname } from '$app/types';
	import { gradingSelectionQuery } from '#lib/domain/grading-selection.js';
	import StudentGradeExport from './StudentGradeExport.svelte';
	let {
		rubric,
		student,
		calculation,
		contextId,
		correctionHref,
		finalized,
		resultLabel
	}: {
		rubric: RubricData;
		student: StudentGrading;
		calculation: ReturnType<typeof calculateStudent>;
		contextId: string;
		correctionHref: ResolvedPathname;
		finalized: boolean;
		resultLabel: (grade: CalculatedGrade) => string;
	} = $props();

	const savedQuizScores = (assessment: RubricAssessment, record?: CorrectionRecord) => {
		if (assessment.kind !== 'quiz' || !record || record.status.startsWith('absent_')) return [];
		const pointsByLine = new Map(record.scores.map(({ lineId, points }) => [lineId, points]));
		return assessment.lines.flatMap((line) => {
			const points = pointsByLine.get(line.id);
			return points == null ? [] : [{ line, points }];
		});
	};
</script>

<div class="summary-identity flex flex-col gap-1">
	<h2 class="panel-title">
		{student.name}
	</h2>
	<p class="text-sm text-muted-foreground">{calculation.complete ? 'Résultats complets' : 'Résultats en attente'}</p>
</div>
<Button href={correctionHref} class="h-auto min-h-11 w-full whitespace-normal">
	Ouvrir la correction détaillée<ChevronRightIcon data-icon="inline-end" />
</Button>
{#if rubric.results.length}<section class="module-results flex flex-col gap-3" aria-label="Résultats du module">
		{#each rubric.results as result (result.id)}
			<div class="flex flex-wrap items-baseline justify-between gap-2">
				<h3 class="text-sm font-medium wrap-anywhere">{result.title}</h3>
				<p class="numeric-result">
					{resultLabel(calculation.results[result.id])}
				</p>
			</div>
		{/each}
	</section>{/if}
{#if rubric && contextId}{#key `${contextId}:${student.id}`}<StudentGradeExport
			{rubric}
			{contextId}
			{student}
		/>{/key}{/if}
<section class="flex flex-col gap-3" aria-label="Évaluations">
	<h3 class="text-sm font-semibold">Évaluations</h3>
	{#each rubric.assessments as assessment (assessment.id)}{@const record = student.corrections.find(
			(item) => item.assessmentId === assessment.id
		)}{@const grade = calculation.assessments[assessment.id]}{@const quizScores = savedQuizScores(assessment, record)}
		<div class="flex flex-col gap-1 border-b pb-3 last:border-b-0 last:pb-0">
			<div class="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
				<h3 class="min-w-0 grow basis-24 text-sm font-medium wrap-anywhere" aria-label={assessment.title}>
					{#if finalized}{assessment.title}{:else}
						<Button
							variant="link"
							href={correctionHref + '?' + gradingSelectionQuery({ assessmentId: assessment.id })}
							aria-label={`Ouvrir ${assessment.title} pour ${student.name}`}
							class="h-auto min-h-11 w-full justify-start gap-1 px-0 text-start wrap-anywhere whitespace-normal"
						>
							{assessment.title}<ChevronRightIcon aria-hidden="true" class="size-4 shrink-0" />
						</Button>
					{/if}
				</h3>
				<p class="min-w-0 text-sm wrap-anywhere tabular-nums">{resultLabel(grade)}</p>
			</div>
			<p class="text-xs text-muted-foreground">
				{assessmentStatusLabels[record?.status ?? 'to_evaluate']}{assessment.purpose === 'formative'
					? ' · Formatif'
					: ''}
			</p>
			{#if grade.penalty > 0}<p class="text-xs text-muted-foreground tabular-nums">
					{formatMark(grade.rawMark)} brut · {grade.latenessDays} jour{grade.latenessDays > 1 ? 's' : ''} · −{formatMark(
						grade.penalty
					)} /20
				</p>{:else if record?.latenessDecision === 'exempt' && assessment.kind === 'project'}<p
					class="text-xs text-muted-foreground"
				>
					Exception de retard accordée
				</p>{:else if record?.latenessDecision === 'refused' && assessment.kind === 'project'}<p
					class="text-xs text-muted-foreground"
				>
					Production refusée
				</p>{/if}{#if grade.state !== 'ready' && grade.issues.length}<p
					class="text-xs wrap-anywhere text-muted-foreground"
				>
					{grade.state === 'invalid'
						? 'Points incompatibles avec le barème actuel.'
						: assessment.kind === 'project' &&
							  record?.status === 'graded' &&
							  !record.submittedAt &&
							  record.latenessDecision === 'automatic'
							? 'Date de remise à renseigner.'
							: 'Évaluation à compléter.'}
				</p>{/if}
			{#if quizScores.length}
				<ul role="list" class="mt-1 flex flex-col gap-1">
					{#each quizScores as { line, points } (line.id)}
						<li class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 text-xs">
							<span class="wrap-anywhere text-muted-foreground">{line.label}</span>
							<span class="text-right font-medium tabular-nums">
								<span class="whitespace-nowrap">{points} / {line.maxPoints}</span>
								{#if points > line.maxPoints}
									<span class="block text-muted-foreground">À corriger</span>
								{/if}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
		</div>{/each}
</section>

<style>
	.summary-identity h2 {
		font: 650 1.5rem/1.15 var(--font-ui);
		letter-spacing: -0.025em;
		overflow-wrap: anywhere;
	}
	.module-results {
		padding-block: 0.25rem;
	}
</style>
