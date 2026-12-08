<script module lang="ts">
	import type { RubricData, StudentGrading } from '#lib/domain/grading.js';
	export type DetailedCorrectionData = {
		rubric: RubricData;
		contextId: string;
		students: StudentGrading[];
		studentId: string;
		requestedAssessmentId?: string | null;
		queueMode?: string;
		finalization?: { finalizedAt: string | null; revision: number };
	};
</script>

<script lang="ts">
	import { formatMark } from '#lib/domain/grade-calculation.js';
	import { projectStudentGradeExport } from '#lib/domain/student-export.js';
	import { gradePolicyLabel } from '#lib/domain/grade-policy.js';
	import StudentGradeExport from './StudentGradeExport.svelte';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ListChecksIcon from '@lucide/svelte/icons/list-checks';
	import UserRoundIcon from '@lucide/svelte/icons/user-round';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import CorrectionIndex from './CorrectionIndex.svelte';
	import DetailedCorrectionDraft from './DetailedCorrectionDraft.svelte';
	let { data }: { data: DetailedCorrectionData } = $props();
	const student = $derived(data.students.find((item) => item.id === data.studentId));
	const context = $derived(data.rubric.contexts.find((item) => item.id === data.contextId));
	const frozenDocument = $derived(student?.finalCalculation ? projectStudentGradeExport(data, student.id) : null);
	let reloadVersion = $state(0);
	let copyMessage = $state('');
	const copyFrozenComment = async () => {
		try {
			await navigator.clipboard.writeText(student?.comment.content ?? '');
			copyMessage = 'Commentaire copié.';
		} catch {
			copyMessage = 'Sélectionnez le commentaire pour le copier.';
		}
	};
	async function reload() {
		await refreshAll();
		reloadVersion += 1;
	}
</script>

{#if student && data.finalization?.finalizedAt}
	<div class="final-frame">
		<section class="frozen-record">
			<header class="frozen-heading">
				<Button
					class="justify-self-start"
					variant="ghost"
					href={resolve('/enseignant/notation') + `?module=${data.rubric.module.id}&contexte=${data.contextId}`}
					>Retour à la notation</Button
				>
				<h1 class="page-title">{student.name}</h1>
				<p class="text-sm text-muted-foreground">
					{data.rubric.module.title} · {context?.className} · {context?.academicYear}
				</p>
			</header>
			<CorrectionIndex
				id="final-student"
				title="Étudiants"
				choiceLabel="Consulter le résultat d’un étudiant"
				navigationLabel="Index des résultats finalisés"
				current={data.students.findIndex((entry) => entry.id === student?.id)}
				entries={data.students.map((entry) => ({
					key: entry.id,
					label: entry.name,
					href: resolve('/enseignant/notation/[contextId]/[studentId]', {
						contextId: data.contextId,
						studentId: entry.id
					})
				}))}
			/>
			<div class="frozen-result">
				{#if student.finalCalculation}
					<h2 class="panel-title">Résultats finalisés</h2>
					<p class="text-sm text-muted-foreground">
						Arrêtés le {new Date(data.finalization.finalizedAt).toLocaleDateString('fr-FR', {
							timeZone: 'Europe/Paris'
						})} · Barème révision {data.rubric.module.revision}.
					</p>
					<dl>
						{#each data.rubric.results as result (result.id)}<div class="flex flex-wrap gap-3">
								<dt>{result.title}</dt>
								<dd class="font-semibold">{formatMark(student.finalCalculation.results[result.id].mark)} /20</dd>
							</div>{/each}
					</dl>
					<details>
						<summary class="cursor-pointer py-3">Référentiel de calcul</summary>
						<p class="mb-2 text-sm">{gradePolicyLabel(context?.latenessPolicy)}</p>
						{#each frozenDocument?.sections ?? [] as section, sectionIndex (data.rubric.assessments[sectionIndex].id)}
							<details class="border-t py-1">
								<summary class="cursor-pointer py-2 text-sm font-medium"
									>{section.title} · {section.mark === null ? 'En attente' : formatMark(section.mark) + ' /20'} · {section.weight}</summary
								>
								{#if section.kind === 'project'}<p class="mb-2 text-sm">
										Note avant pénalité · {formatMark(section.rawMark)} /20. {section.latenessDecision === 'exempt'
											? 'Exception de retard accordée.'
											: section.latenessDecision === 'refused'
												? 'Projet refusé.'
												: `Retard de ${section.latenessDays} jour${section.latenessDays > 1 ? 's' : ''} · pénalité de ${formatMark(section.penalty)} point${section.penalty > 1 ? 's' : ''}.`}
									</p>{/if}
								{#each section.groups as group, groupIndex (data.rubric.assessments[sectionIndex].groups[groupIndex].id)}
									<h3 class="mt-2 text-sm font-medium">{group.title}</h3>
									<dl class="text-sm">
										{#each group.lines as line, lineIndex (lineIndex)}<div class="flex flex-wrap justify-between gap-2">
												<dt>{line.label}</dt>
												<dd class="tabular-nums">{line.points ?? 'Non renseigné'} / {line.maximum}</dd>
											</div>{/each}
									</dl>
								{/each}
								{#each section.contributions as contribution, index (index)}<p class="mt-2 text-sm">
										{contribution.title} · contribution de {formatMark(contribution.mark)} /20.
									</p>{/each}
							</details>
						{/each}
					</details>
					<StudentGradeExport rubric={data.rubric} contextId={data.contextId} {student} />
					{#if student.comment.content}<details>
							<summary class="cursor-pointer py-3">Commentaire semestriel privé</summary>
							<p class="mb-2 wrap-anywhere whitespace-pre-wrap">{student.comment.content}</p>
							<Button type="button" variant="outline" onclick={copyFrozenComment}>Copier le commentaire</Button
							>{#if copyMessage}<p role="status">{copyMessage}</p>{/if}
						</details>{/if}
				{:else}<p>Cet étudiant a rejoint la classe après sa finalisation. Rouvrez la notation pour l’évaluer.</p>{/if}
			</div>
		</section>
	</div>
{:else if student && data.rubric.assessments.length > 0}
	{#key `${data.contextId}:${data.studentId}:${data.requestedAssessmentId ?? ''}:${data.queueMode}:${reloadVersion}`}
		<DetailedCorrectionDraft {data} {student} onreload={reload} />
	{/key}
{:else}
	<Empty.Root variant="surface">
		<Empty.Header>
			<Empty.Media variant="icon">
				{#if student}<ListChecksIcon aria-hidden="true" />{:else}<UserRoundIcon aria-hidden="true" />{/if}
			</Empty.Media>
			<Empty.Title>{student ? 'Aucune évaluation à corriger' : 'Étudiant indisponible'}</Empty.Title>
			<Empty.Description
				>{student
					? 'Ajoutez une évaluation au barème du module pour commencer.'
					: 'Cet étudiant ne figure plus dans cette classe.'}</Empty.Description
			>
		</Empty.Header>
		<Empty.Content
			><Button
				href={resolve('/enseignant/notation') +
					`?module=${data.rubric.module.id}&contexte=${data.contextId}&etudiant=${data.studentId}`}
				variant="outline"
				class="min-h-11">Retour à la grille</Button
			></Empty.Content
		>
	</Empty.Root>
{/if}

<style>
	.final-frame {
		container: assessment-desk / inline-size;
	}
	.frozen-record {
		display: grid;
		min-width: 0;
		gap: 1.25rem;
	}
	.frozen-heading {
		display: grid;
		gap: 0.45rem;
	}
	.frozen-result {
		display: grid;
		align-content: start;
		gap: 1rem;
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: clamp(1rem, 2vw, 2rem);
	}
	.frozen-result > dl {
		padding: 0.75rem 1rem;
		background: var(--muted);
		border-radius: var(--radius-md);
	}
	.frozen-result > dl > div {
		justify-content: space-between;
		font-variant-numeric: tabular-nums;
	}
	.frozen-result > details {
		border-block-start: 1px solid var(--border);
	}
	@container assessment-desk (min-width:61rem) {
		.frozen-record {
			grid-template-columns: clamp(10rem, 18%, 16rem) minmax(0, 1fr);
			grid-template-areas: 'heading heading' 'index result';
			align-items: start;
			gap: 1.5rem 2rem;
		}
		.frozen-record > :global(.file-index) {
			grid-area: index;
			align-self: start;
			max-height: calc(100dvh - 6rem);
			position: sticky;
			top: 5rem;
			overflow-y: auto;
		}
		.frozen-heading {
			grid-area: heading;
		}
		.frozen-result {
			grid-area: result;
		}
	}
</style>
