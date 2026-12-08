<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import type { PageProps } from './$types';
	import ModuleLibrary from '#lib/components/teacher/ModuleLibrary.svelte';
	let { data }: PageProps = $props();
</script>

<PageHead
	title="Mes cours"
	description="Retrouver les cours, leurs contenus, leurs évaluations et leurs liens étudiants."
/>
<ModuleLibrary modules={data.modules} />
