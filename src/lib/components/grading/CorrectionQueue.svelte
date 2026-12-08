<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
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
		assessmentId,
		onassessment
	}: {
		grid: GradeGridData;
		mode: 'evaluations' | 'blocages';
		assessmentId: string | null;
		onassessment: (id: string) => void;
	} = $props();
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	let search = $state('');
	let limit = $state(40);
	const status = $derived(gradeExportStatus(grid));
	const assessment = $derived(
		grid.rubric?.assessments.find((item) => item.id === assessmentId) ?? grid.rubric?.assessments[0]
	);
	const normalize = (value: string) =>
		value
			.normalize('NFD')
			.replace(/\p{Diacritic}/gu, '')
			.toLocaleLowerCase('fr');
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
	const filtered = $derived(
		items.filter((item) => normalize(item.name + ' ' + item.assessmentTitle).includes(normalize(search)))
	);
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
		<p class="text-sm text-muted-foreground">
			{mode === 'blocages'
				? status.complete + ' / ' + status.total + ' étudiants prêts pour l’export de classe.'
				: 'Suivez la même évaluation d’un étudiant au suivant.'}
		</p>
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
					<li class="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2">
						<div class="min-w-0 flex-1">
							<strong class="text-sm wrap-anywhere">{entry.name}</strong>
							<p class="text-sm wrap-anywhere text-muted-foreground">
								{mode === 'blocages' ? entry.assessmentTitle + ' · ' : ''}{entry.reason}
							</p>
						</div>
						<Button
							variant="outline"
							href={href(entry)}
							aria-label={'Ouvrir ' + entry.assessmentTitle + ' pour ' + entry.name}
							>{grid.finalization?.finalizedAt ? 'Consulter' : 'Ouvrir'}</Button
						>
					</li>
				{/each}
			</ol>
			{#if filtered.length > limit}<Button
					type="button"
					class="justify-self-start"
					variant="outline"
					onclick={() => (limit += 40)}>Afficher la suite</Button
				>{/if}
		{:else}<p class="text-sm">
				{search
					? 'Aucune correction ne correspond à la recherche.'
					: status.ready
						? 'Tous les résultats requis sont complets.'
						: status.reason || 'Aucune correction à afficher.'}
			</p>{/if}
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
		padding-inline: 1rem;
	}
	.queue-filters :global([data-slot='native-select-wrapper']) {
		width: 100%;
	}
	.queue-list li {
		align-items: center;
		padding-block: 0.68rem;
	}
	.queue-filters :global(label) {
		display: block;
		margin-bottom: 0.3rem;
	}
	@media (min-width: 70rem) {
		.queue-work {
			grid-template-columns: minmax(13rem, 0.6fr) minmax(0, 1.9fr);
			column-gap: clamp(1.5rem, 4vw, 4rem);
		}
		.queue-work header {
			grid-column: 1/-1;
		}
		.queue-filters {
			background: var(--muted);
			padding: 1rem;
			border-radius: var(--radius-lg);
		}
	}
</style>
