<script lang="ts">
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import { gradingSelectionQuery } from '#lib/domain/grading-selection.js';
	import type { OralWorkspaceData } from '#lib/domain/oral-defense.js';

	let { data }: { data: OralWorkspaceData } = $props();
	const link = $derived(
		`${resolve('/enseignant/modules/[moduleId]/bareme', { moduleId: data.module.id })}?retour=notation&${gradingSelectionQuery({ academicYear: data.academicYear, classId: data.classId, moduleId: data.module.id, contextId: data.contextId })}`
	);
</script>

<div class="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-control border p-3">
	<div class="min-w-0">
		<p class="text-sm font-semibold">Aucun critère pour cette soutenance</p>
		<p class="mt-1 text-sm wrap-anywhere text-muted-foreground">
			Ajoutez les critères de {data.assessment.title} au barème du module pour pouvoir attribuer des points.
		</p>
	</div>
	<Button href={link} variant="outline">Configurer le barème</Button>
</div>
