<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import type { PublicationReviewData } from '#lib/domain/publication.js';
	import PublicationReview from '#lib/components/publication/PublicationReview.svelte';
	let { data }: { data: PublicationReviewData } = $props();
</script>

<PageHead
	title="Partage du cours · {data.module.title}"
	description="Examiner la page étudiante, les changements diffusés et les liens de partage."
/>
{#key `${data.module.id}:${data.selected?.context.id ?? 'none'}`}<PublicationReview {data} />{/key}
