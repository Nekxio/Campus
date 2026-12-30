<script lang="ts">
	import type { SuperForm } from 'sveltekit-superforms';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import type { RubricAssessment } from '#lib/domain/grading.js';
	import type { AssessmentInput, CorrectionDraft } from '#lib/grading/correction-form.js';
	import { scoreDraftSummary } from '#lib/grading/score-draft.js';
	import CriterionScore from './CriterionScore.svelte';

	let {
		form,
		assessment,
		assessmentIndex,
		current,
		pending,
		activeGroup,
		onGroupChange
	}: {
		form: SuperForm<CorrectionDraft, string>;
		assessment: RubricAssessment;
		assessmentIndex: number;
		current: AssessmentInput;
		pending: boolean;
		activeGroup: string;
		onGroupChange: (value: string) => void;
	} = $props();
	const absent = $derived(current.status === 'absent_justified' || current.status === 'absent_unjustified');
</script>

{#snippet groupFields(group: RubricAssessment['groups'][number])}
	<div class="criteria-scroll" role="region" aria-label={`Critères de ${group.title}`} tabindex="-1">
		<Form.Field {form} name={`assessments[${assessmentIndex}].scores`} class="criterion-list flex flex-col gap-0">
			{#each assessment.lines as line, lineIndex (line.id)}{#if line.groupId === group.id}<CriterionScore
						{form}
						{assessmentIndex}
						scoreIndex={lineIndex}
						{line}
						{absent}
						required={current.status === 'graded' &&
							!(assessment.kind === 'project' && current.latenessDecision === 'refused')}
						disabled={absent || pending}
					/>{/if}{/each}
		</Form.Field>
	</div>
{/snippet}

<div class="work-area">
	<Tabs.Root orientation="horizontal" value={activeGroup} onValueChange={onGroupChange} class="min-w-0 flex-col gap-2">
		<div class="criteria-heading flex min-w-0 flex-col gap-2">
			<div class="criteria-title flex min-w-0 flex-wrap items-center justify-between gap-3 wrap-anywhere">
				<h2 id="correction-entry" tabindex="-1" class="correction-jump-target panel-title">
					{assessment.groups.find((group) => group.id === activeGroup)?.title}
				</h2>
				<output class="text-sm font-medium tabular-nums" aria-label="Total du groupe"
					>{scoreDraftSummary(assessment, current, activeGroup)}</output
				>
			</div>
			{#if assessment.groups.length > 1}
				<Tabs.List
					aria-label="Groupes de critères"
					class="criteria-index h-auto max-w-full flex-wrap justify-start gap-1 p-0"
					>{#each assessment.groups as group (group.id)}<Tabs.Trigger
							value={group.id}
							class="min-h-11 whitespace-normal">{group.title}</Tabs.Trigger
						>{/each}</Tabs.List
				>
			{/if}
		</div>
		<p class="text-sm text-muted-foreground">
			Points entiers. Un champ vide reste non noté.{absent
				? ' Les points saisis sont conservés pendant l’absence et exclus du calcul.'
				: ''}
		</p>

		{#each assessment.groups as group (group.id)}
			{#if assessment.groups.length > 1}
				<Tabs.Content value={group.id} class="min-w-0">{@render groupFields(group)}</Tabs.Content>
			{:else}
				{@render groupFields(group)}
			{/if}
		{/each}
	</Tabs.Root>
</div>

<style>
	.work-area {
		min-width: 0;
	}
	.criteria-title h2 {
		font: 620 1.25rem/1.12 var(--font-ui);
	}
	.work-area :global(.criteria-index) {
		width: fit-content;
		background: transparent;
		border-radius: 0;
		box-shadow: none;
	}
	.work-area :global(.criteria-index [role='tab']) {
		border: 0;
		border-bottom: 2px solid transparent;
		border-radius: 0;
		box-shadow: none;
		padding: 0.25rem 0.55rem;
	}
	.work-area :global(.criteria-index [aria-selected='true']) {
		border-color: var(--primary);
		color: var(--foreground);
	}
	.criteria-scroll {
		padding: 0.25rem;
		outline-offset: 0.25rem;
	}
	.criteria-scroll:focus-visible,
	.correction-jump-target:focus-visible {
		outline: 2px solid var(--ring);
	}
	.correction-jump-target {
		scroll-margin-block: 0.75rem;
	}
</style>
