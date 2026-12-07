<script lang="ts">
	import { onDestroy } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { checkCalendarForSession } from './daily-sync.js';

	let { session }: { session: string } = $props();
	let notice = $state('');
	let retry: ReturnType<typeof setTimeout>;
	let checkVersion = 0;

	const check = async () => {
		clearTimeout(retry);
		const version = ++checkVersion;
		if (document.visibilityState !== 'visible') return;
		const result = await checkCalendarForSession(session);
		if (version !== checkVersion) return;
		if (result.changed)
			notice =
				'Le calendrier de l’école a changé. Rechargez la page après avoir enregistré votre travail pour voir les nouvelles séances.';
		if (result.retryAt !== undefined) retry = setTimeout(check, Math.max(0, result.retryAt - Date.now()));
	};

	afterNavigate(() => void check());
	onDestroy(() => {
		checkVersion += 1;
		clearTimeout(retry);
	});
</script>

<svelte:document onvisibilitychange={() => void check()} />
{#if notice}
	<div
		role="status"
		class="mb-5 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-control border p-3 text-sm"
	>
		<p class="max-w-prose min-w-0">{notice}</p>
		<a href={resolve('/enseignant/applications#calendrier')} class="font-medium underline underline-offset-4"
			>Vérifier le calendrier</a
		>
	</div>
{/if}
