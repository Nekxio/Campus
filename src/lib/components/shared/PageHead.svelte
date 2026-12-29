<script lang="ts">
	import { asset } from '$app/paths';
	import { page } from '$app/state';

	const images = {
		campus: { path: 'campus-og.png', alt: 'Campus. Préparer, évaluer, partager les cours.' },
		course: { path: 'share/course.png', alt: 'Campus. Supports et consignes du cours.' },
		directory: { path: 'share/directory.png', alt: 'Campus. Les cours de la classe.' },
		quiz: { path: 'share/quiz.png', alt: 'Campus. Rejoindre le quiz.' }
	} as const;
	let {
		title,
		description,
		image = 'campus',
		publicContent = false
	}: {
		title: string;
		description: string;
		image?: keyof typeof images;
		publicContent?: boolean;
	} = $props();
	const preview = $derived(images[image]);
	const imageUrl = $derived(new URL(asset(preview.path), page.url.href).href);
	const pageTitle = $derived(`${title} · Campus`);
	const shareTitle = $derived(publicContent ? pageTitle : image === 'quiz' ? 'Quiz · Campus' : 'Campus');
	const shareDescription = $derived(
		publicContent || image === 'quiz' ? description : 'Préparer, évaluer et partager les cours avec Campus.'
	);
</script>

<svelte:head>
	<title>{pageTitle}</title>
	<meta name="description" content={description} />
	<meta property="og:title" content={shareTitle} />
	<meta property="og:description" content={shareDescription} />
	{#if publicContent}
		<meta property="og:url" content={page.url.origin + page.url.pathname} />
	{/if}
	<meta property="og:image" content={imageUrl} />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content={preview.alt} />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:image" content={imageUrl} />
	<meta name="twitter:image:alt" content={preview.alt} />
	<meta name="twitter:title" content={shareTitle} />
	<meta name="twitter:description" content={shareDescription} />
</svelte:head>
