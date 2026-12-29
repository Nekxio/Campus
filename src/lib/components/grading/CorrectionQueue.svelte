<script lang="ts">
	import { onMount } from 'svelte';
	import { localSearch } from '#lib/teaching/workspace-search.js';
	import { resolve } from '$app/paths';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { blockingCorrectionQueue, gradeExportStatus } from '#lib/domain/grade-export.js';
	import { formatMark } from '#lib/domain/grade-calculation.js';
	import type { GradeGridData } from '#lib/domain/grading.js';
	let {
		grid,
		mode,
		search = $bindable(),
		limit = $bindable(),
		assessmentId,
		onassessment
	}: {
		grid: GradeGridData;
		mode: 'evaluations' | 'blocages';
		search: string;
		limit: number;
		assessmentId: string | null;
		onassessment: (id: string) => void;
	} = $props();
	let ready = $state(false);
	let searchInput = $state<HTMLInputElement | null>(null);
	onMount(() => {
		ready = true;
	});
	const status = $derived(gradeExportStatus(grid));
	const assessment = $derived(
		grid.rubric?.assessments.find((item) => item.id === assessmentId) ?? grid.rubric?.assessments[0]
	);
	const matches = $derived(localSearch(search));
	const items = $derived.by(() => {
		if (mode === 'blocages') return blockingCorrectionQueue(grid, status);
		const section = assessment;
		if (!section) return [];
		return status.calculated.map(({ student, calculation }) => {
			const grade = calculation.assessments[section.id];
			return {
				studentId: student.id,
				name: student.name,
				assessmentId: section.id,
				assessmentTitle: section.title,
				reason: grade.state === 'ready' ? formatMark(grade.mark) + ' /20' : grade.issues.join(' ')
			};
		});
	});
	const filtered = $derived(items.filter((item) => matches(item.name + ' ' + item.assessmentTitle)));
	const href = (entry: (typeof items)[number]) =>
		resolve('/enseignant/notation/[contextId]/[studentId]', {
			contextId: grid.contextId!,
			studentId: entry.studentId
		}) + `?evaluation=${entry.assessmentId}&file=${mode}`;
</script>

<section
	class="queue-work min-w-0"
	aria-label={mode === 'blocages' ? 'Blocages de l’export' : 'Corrections par évaluation'}
>
	<header>
		<h2 class="panel-title">{mode === 'blocages' ? 'Blocages de l’export' : 'Corriger une évaluation'}</h2>
		{#if mode === 'blocages'}<p class="text-sm text-muted-foreground">
				{status.complete} / {status.total}
				{status.total > 1 ? 'étudiants prêts' : 'étudiant prêt'} pour l’export de classe.
			</p>{/if}
	</header>
	<div class="queue-filters">
		{#if mode === 'evaluations'}<div>
				<Label for="queue-assessment">Évaluation à corriger</Label><NativeSelect.Root
					id="queue-assessment"
					disabled={!ready}
					value={assessment?.id}
					onchange={(event) => onassessment(event.currentTarget.value)}
				>
					{#each grid.rubric?.assessments ?? [] as entry (entry.id)}<NativeSelect.Option value={entry.id}
							>{entry.title}</NativeSelect.Option
						>{/each}</NativeSelect.Root
				>
			</div>{/if}
		<div>
			<Label for="queue-search">Rechercher dans les corrections</Label><Input
				type="search"
				id="queue-search"
				class="min-h-11"
				bind:ref={searchInput}
				bind:value={search}
			/>
		</div>
	</div>
	<div class="queue-list">
		<p role="status" class="text-sm text-muted-foreground">
			{filtered.length} correction{filtered.length > 1 ? 's' : ''}
			{mode === 'blocages' ? 'à traiter' : ''}
		</p>
		{#if filtered.length}
			<ol class="divide-y">
				{#each filtered.slice(0, limit) as entry (entry.studentId + entry.assessmentId)}
					<li>
						<Button
							variant="ghost"
							href={href(entry)}
							class="queue-link w-full justify-start gap-3 text-start"
							aria-label={(grid.finalization?.finalizedAt ? 'Consulter ' : 'Ouvrir ') +
								entry.assessmentTitle +
								' pour ' +
								entry.name}
							aria-describedby={'reason-' + entry.studentId + '-' + entry.assessmentId}
						>
							<span class="queue-entry">
								<span class="wrap-anywhere">{entry.name}</span>
								<span
									id={'reason-' + entry.studentId + '-' + entry.assessmentId}
									class="font-normal wrap-anywhere text-muted-foreground tabular-nums"
								>
									{mode === 'blocages' ? entry.assessmentTitle + ' · ' : ''}{entry.reason}
								</span>
							</span>
							<ChevronRightIcon data-icon="inline-end" aria-hidden="true" />
						</Button>
					</li>
				{/each}
			</ol>
			{#if filtered.length > limit}<Button
					type="button"
					class="min-h-11 sm:justify-self-start"
					variant="outline"
					onclick={() => (limit += 40)}>Afficher la suite</Button
				>{/if}
		{:else}<p class="text-sm">
				{search
					? 'Aucune correction ne correspond à la recherche.'
					: status.ready
						? 'Tous les résultats requis sont complets.'
						: status.reason || 'Aucune correction à afficher.'}
			</p>
			{#if search}
				<Button
					variant="link"
					onclick={() => {
						search = '';
						searchInput?.focus();
					}}>Effacer la recherche</Button
				>
			{/if}
		{/if}
	</div>
</section>

<style>
	.queue-work {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
		gap: 1rem;
	}
	.queue-filters {
		display: grid;
		gap: 0.75rem;
		align-content: start;
	}
	.queue-list {
		display: grid;
		gap: 0.5rem;
	}
	.queue-list ol {
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 0.25rem;
		container: queue / inline-size;
	}
	.queue-filters :global([data-slot='native-select-wrapper']) {
		width: 100%;
	}
	.queue-entry {
		display: grid;
		min-width: 0;
		flex: 1;
	}
	@container queue (min-width: 30rem) {
		.queue-entry {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr);
			gap: 1rem;
			align-items: baseline;
		}
		.queue-entry > :last-child {
			text-align: end;
		}
	}
	.queue-filters :global(label) {
		display: block;
		margin-bottom: 0.3rem;
	}
	@container workspace (width >= 33rem) {
		.queue-filters:has(> div + div) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: end;
		}
	}
</style>
