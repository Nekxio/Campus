<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import OralWorkspace from '#lib/components/grading/OralWorkspace.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<PageHead
	title="{data.workspace.assessment.title} · Soutenance"
	description="Organiser les passages et évaluer les étudiants pendant la soutenance."
/>
{#key data.workspace.contextId + '/' + data.workspace.assessment.id}
	<OralWorkspace data={data.workspace} />
{/key}
