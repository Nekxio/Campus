<script lang="ts">
	import CourseMarkdown from '#lib/components/publication/CourseMarkdown.svelte';
	import type { RubricAssessment } from '#lib/domain/grading.js';
	import { rubricMaximum, rubricMaximumLabel } from '#lib/grading/rubric-form.js';

	let { assessment }: { assessment: RubricAssessment } = $props();
	const groups = $derived(Map.groupBy(assessment.lines, (line) => line.groupId));
</script>

{#each assessment.groups as group (group.id)}
	{@const lines = groups.get(group.id) ?? []}
	<div class="min-w-0">
		<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 bg-muted px-3 py-2 text-sm">
			<h3 class="font-semibold wrap-anywhere">{group.title || 'Groupe sans nom'}</h3>
			{#if assessment.groups.length > 1 && lines.length}
				<span class="tabular-nums">{rubricMaximumLabel(assessment, group.id)}</span>
			{/if}
		</div>
		<ul class="divide-y">
			{#each lines as line (line.id)}
				<li
					class="criterion grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 px-3 py-2 text-sm"
				>
					<p class="font-medium wrap-anywhere">{line.label || 'Sans intitulé'}</p>
					<span class="text-end font-medium tabular-nums">
						{#if rubricMaximum([line]) === null}
							À corriger
						{:else if assessment.kind === 'quiz'}
							{line.maxPoints} question{line.maxPoints > 1 ? 's' : ''}
						{:else}
							{line.maxPoints} pt{line.maxPoints > 1 ? 's' : ''}
						{/if}
					</span>
					{#if line.description.trim()}
						<div class="col-span-2 max-w-prose min-w-0 wrap-anywhere text-muted-foreground">
							<CourseMarkdown text={line.description} headingLevel={4} compact />
						</div>
					{/if}
				</li>
			{:else}
				<li class="px-3 py-2 text-sm text-muted-foreground">Aucun critère dans ce groupe.</li>
			{/each}
		</ul>
	</div>
{/each}

<style>
	@container rubric (min-width: 48rem) {
		.criterion {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.7fr) minmax(6rem, 0.6fr);
		}
		.criterion > div {
			grid-column: 2;
			grid-row: 1;
		}
		.criterion > span {
			grid-column: 3;
		}
	}
</style>
