<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import PublicCourse from '#lib/components/publication/PublicCourse.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<PageHead
	title="{data.snapshot.title} · {data.snapshot.className}"
	description={data.snapshot.description.trim().slice(0, 160) || 'Consulter les supports et les consignes du cours.'}
	image="course"
	publicContent
/>
{#key data.contextId}
	<PublicCourse {data} quizEmail={data.quizEmail} />
{/key}
