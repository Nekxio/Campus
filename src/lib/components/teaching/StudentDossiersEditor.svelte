<script lang="ts">
	import { resolve } from '$app/paths';
	import { Input } from '#lib/components/ui/input/index.js';
	import { formatCourseDeadline } from '#lib/components/publication/course-presentation.js';
	import { workDraftSchema } from '#lib/domain/contracts.js';
	import { onMount, tick, untrack } from 'svelte';
	import type { SuperForm } from 'sveltekit-superforms';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import type { EditorData } from '#lib/teaching/types.js';
	import type { ModuleEditorInput } from './module-editor-input.js';
	import { getCourseRemoval } from './course-removal.js';
	import EditorFields from './EditorFields.svelte';
	import StudentResourceChoices from './StudentResourceChoices.svelte';

	const requestRemoval = getCourseRemoval();
	let {
		form,
		moduleId,
		pending,
		continuous,
		assessments
	}: {
		form: SuperForm<ModuleEditorInput, string>;
		moduleId: string | null;
		pending: boolean;
		continuous: boolean;
		assessments: NonNullable<EditorData['dossierAssessments']>;
	} = $props();
	const { form: data } = untrack(() => form);
	const dossiers = $derived(($data.studentContent.dossiers ?? []).map((item) => ({ ...item })));
	const available = $derived(
		assessments.filter((assessment) => !dossiers.some((dossier) => dossier.assessmentId === assessment.id))
	);
	let chosen = $state('');
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	const addWork = async () => {
		const id = crypto.randomUUID();
		$data.preparation.workDrafts = [
			...$data.preparation.workDrafts,
			{ id, title: '', instructions: '', deliverables: '', criteria: '', url: '' }
		];
		await tick();
		document.getElementById('work-' + id)?.focus();
	};
	let targets = $state<Record<string, string>>({});
	const addDossier = async (assessmentId: string, work?: ModuleEditorInput['preparation']['workDrafts'][number]) => {
		if (!available.some((a) => a.id === assessmentId)) return;
		if (work && !workDraftSchema.safeParse(work).success) {
			await form.validateForm({ update: true, focusOnError: true });
			return;
		}
		const dossier = {
			assessmentId,
			instructions: work?.instructions ?? '',
			resourceIds: [],
			...(work && { subject: work.title, instructionsSupplement: work.criteria }),
			...(work && (work.deliverables || work.url)
				? { submission: { body: work.deliverables, assignmentUrl: work.url || undefined } }
				: {})
		};
		const { preparation, studentContent } = $data;
		$data = {
			...$data,
			preparation: work
				? { ...preparation, workDrafts: preparation.workDrafts.filter((w) => w.id !== work.id) }
				: preparation,
			studentContent: { ...studentContent, dossiers: [...dossiers, dossier] }
		};
		chosen = '';
		await tick();
		document.getElementById(`dossier-${assessmentId}-instructions`)?.focus();
	};
	const removeDossier = (assessmentId: string) => {
		const { studentContent } = $data;
		$data.studentContent = {
			...studentContent,
			dossiers: dossiers.filter((dossier) => dossier.assessmentId !== assessmentId),
			exercises: studentContent.exercises.map((exercise) => {
				if (!exercise.links) return exercise;
				const links = exercise.links.filter(
					({ target }) => target.kind !== 'dossier' || target.assessmentId !== assessmentId
				);
				return links.length === exercise.links.length ? exercise : { ...exercise, links };
			})
		};
	};
</script>

<Form.Fieldset {form} name="preparation.workDrafts" class="min-w-0 gap-4">
	<Form.Legend variant="item">Travaux en préparation</Form.Legend>
	<Form.Description
		>Préparez vos consignes avant le barème. Elles restent privées jusqu’à leur rattachement à une évaluation.</Form.Description
	>
	{#each $data.preparation.workDrafts as work, i (work.id)}
		{@const path = `preparation.workDrafts[${i}]` as const}
		<Form.Fieldset {form} name={path} class="min-w-0 gap-4 border-t pt-4">
			<Form.Legend>Brouillon privé · {i + 1}</Form.Legend>
			<EditorFields
				{form}
				name={`${path}.title`}
				id={'work-' + work.id}
				label="Sujet du travail"
				required
				maxlength={200}
			/>
			<EditorFields
				{form}
				name={`${path}.instructions`}
				id={'instructions-' + work.id}
				label="Consignes du travail"
				required={false}
				multiline
				maxlength={12000}
			/>
			<div class="grid gap-4 lg:grid-cols-2">
				<EditorFields
					{form}
					name={`${path}.deliverables`}
					id={'deliverables-' + work.id}
					label="Livrables attendus"
					required={false}
					multiline
					maxlength={10000}
				/>
				<EditorFields
					{form}
					name={`${path}.criteria`}
					id={'criteria-' + work.id}
					label="Critères d’évaluation"
					required={false}
					multiline
					maxlength={7000}
				/>
			</div>
			<EditorFields
				{form}
				name={`${path}.url`}
				id={'url-' + work.id}
				label="Lien de dépôt externe"
				type="url"
				required={false}
				description="Teams ou autre service de l’établissement. Aucun fichier ne transite par Campus."
			/>
			{#if available.length}
				<div class="flex flex-wrap gap-2">
					<NativeSelect.Root
						aria-label={'Évaluation pour le travail ' + (i + 1)}
						class="w-full min-w-0 sm:w-auto [&_select]:min-h-11"
						value={targets[work.id] ?? ''}
						onchange={(event) => (targets[work.id] = event.currentTarget.value)}
					>
						<NativeSelect.Option value="">Choisir une évaluation</NativeSelect.Option>
						{#each available as a (a.id)}<NativeSelect.Option value={a.id}>{a.title}</NativeSelect.Option>{/each}
					</NativeSelect.Root>
					<Button
						type="button"
						class="h-auto min-h-11 whitespace-normal"
						disabled={!targets[work.id]}
						onclick={() => addDossier(targets[work.id], work)}>Créer la fiche du dossier</Button
					>
				</div>
				{#if continuous}<p class="text-sm text-muted-foreground">
						Après rattachement, l’enregistrement peut rendre la fiche visible. Passez en brouillon dans Partage pour la
						relire avant diffusion.
					</p>{/if}
			{:else if moduleId}
				<Button
					type="button"
					disabled={pending}
					href={resolve('/enseignant/modules/[moduleId]/bareme', { moduleId })}
					variant="link"
					class="self-start px-0">Préparer le barème</Button
				>
			{/if}
			<Button
				type="button"
				variant="destructive-ghost"
				class="self-start"
				onclick={(e) =>
					requestRemoval({
						trigger: e.currentTarget,
						title: 'Retirer ce travail en préparation ?',
						description: 'Ce brouillon privé sera retiré. Le barème restera inchangé.',
						privateOnly: true,
						returnId: 'add-work',
						remove: () => {
							$data.preparation.workDrafts = $data.preparation.workDrafts.filter((w) => w.id !== work.id);
						}
					})}>Retirer ce brouillon</Button
			>
			<Form.FieldErrors />
		</Form.Fieldset>
	{/each}
	<Button
		id="add-work"
		type="button"
		variant="outline"
		disabled={$data.preparation.workDrafts.length >= 20}
		class="self-start"
		onclick={addWork}>Préparer un travail</Button
	>
	<Form.FieldErrors />
</Form.Fieldset>

<Form.Fieldset {form} name="studentContent.dossiers" id="course-dossiers" tabindex={-1} class="gap-4">
	<Form.Legend variant="item" class="mb-3">Dossiers à remettre</Form.Legend>
	{#each dossiers as dossier, index (dossier.assessmentId)}
		{@const assessment = assessments.find((a) => a.id === dossier.assessmentId)}
		{@const title = assessment?.title}
		<Form.Fieldset {form} name={`studentContent.dossiers[${index}]`} class="gap-4 border-t pt-2">
			<Form.Legend class="pr-3 leading-snug">{title ?? 'Évaluation indisponible'}</Form.Legend>
			{#if moduleId && assessment}
				<div class="flex flex-wrap items-center gap-x-4 text-sm">
					{#if assessment.dueAt}<time datetime={assessment.dueAt}
							>À remettre le {formatCourseDeadline(assessment.dueAt)}</time
						>{:else}<span>Échéance à définir</span>{/if}
					<Button
						variant="link"
						class="px-0"
						disabled={pending}
						href={resolve(
							`/enseignant/modules/[moduleId]/bareme?evaluation=${assessment.id}${assessment.contextId ? '&contexte=' + assessment.contextId : ''}#${assessment.dueAt ? 'deadline-' + assessment.contextId + '-' + assessment.id + '-due' : 'echeances'}`,
							{ moduleId }
						)}>Barème et échéance</Button
					>
				</div>
			{/if}
			<EditorFields
				{form}
				name={`studentContent.dossiers[${index}].subject`}
				id={'subject-' + dossier.assessmentId}
				label="Sujet"
				required={false}
				multiline
				compact
				maxlength={20000}
			/>
			<EditorFields
				{form}
				name={`studentContent.dossiers[${index}].instructions`}
				id={`dossier-${dossier.assessmentId}-instructions`}
				label="Consignes du dossier"
				required={false}
				multiline
				maxlength={20000}
			/>
			<EditorFields
				{form}
				name={`studentContent.dossiers[${index}].instructionsSupplement`}
				id={'criteria-' + dossier.assessmentId}
				label="Précisions sur les critères"
				required={false}
				multiline
				compact
				maxlength={20000}
			/>
			{#if dossier.submission}
				<EditorFields
					{form}
					name={`studentContent.dossiers[${index}].submission.body`}
					id={'submission-' + dossier.assessmentId}
					label="Livrables et modalités de remise"
					required={false}
					multiline
					compact
					maxlength={10000}
				/>
				<Form.Field {form} name={`studentContent.dossiers[${index}].submission.assignmentUrl`}>
					<Form.Control id={'url-' + dossier.assessmentId}>
						{#snippet children({ props })}
							<Form.Label>Lien de dépôt externe</Form.Label>
							<Input
								{...props}
								type="url"
								value={dossier.submission?.assignmentUrl ?? ''}
								oninput={(e) => {
									$data.studentContent.dossiers![index].submission!.assignmentUrl = e.currentTarget.value || undefined;
								}}
							/>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			{:else}
				<Button
					type="button"
					variant="outline"
					class="h-auto min-h-11 self-start whitespace-normal"
					onclick={() => {
						$data.studentContent.dossiers![index].submission = { body: '' };
					}}>Préciser les livrables et le dépôt</Button
				>
			{/if}
			<StudentResourceChoices
				{form}
				name={`studentContent.dossiers[${index}].resourceIds`}
				resources={$data.resources}
				selected={dossier.resourceIds}
				onchange={(ids) => {
					$data.studentContent.dossiers = dossiers.map((item) =>
						item.assessmentId === dossier.assessmentId ? { ...item, resourceIds: ids } : item
					);
				}}
			/>
			<Button
				type="button"
				variant="destructive-outline"
				class="self-start"
				aria-haspopup="dialog"
				onclick={(event) =>
					requestRemoval({
						trigger: event.currentTarget,
						title: title ? `Retirer la fiche « ${title} » ?` : 'Retirer la fiche du dossier ?',
						description:
							'Les consignes de cette fiche et les renvois vers elle seront supprimés. L’évaluation sera conservée.',
						returnId: 'course-dossiers',
						remove: () => removeDossier(dossier.assessmentId)
					})}>Retirer la fiche du dossier</Button
			>
			<Form.FieldErrors />
		</Form.Fieldset>
	{/each}
	{#if available.length && dossiers.length < 100}
		<Form.Control id="dossier-assessment">
			{#snippet children({ props })}
				<Form.Label>Évaluation du dossier</Form.Label>
				<div class="flex flex-wrap items-center gap-3">
					<NativeSelect.Root
						{...props}
						disabled={!ready}
						value={chosen}
						onchange={(event) => {
							chosen = event.currentTarget.value;
						}}
						class="w-full sm:w-auto"
					>
						<NativeSelect.Option value="">Choisir une évaluation</NativeSelect.Option>
						{#each available as assessment (assessment.id)}
							<NativeSelect.Option value={assessment.id}>{assessment.title}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
					<Button
						type="button"
						variant="outline"
						class="w-full sm:w-fit"
						disabled={!chosen}
						onclick={() => addDossier(chosen)}>Ajouter le dossier</Button
					>
				</div>
			{/snippet}
		</Form.Control>
	{:else if assessments.length === 0 && dossiers.length === 0}
		<Form.Description>Enregistrez un barème avant d’ajouter un dossier.</Form.Description>
	{/if}
	<Form.FieldErrors />
</Form.Fieldset>
