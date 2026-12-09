<script lang="ts">
	import { tick } from 'svelte';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { afterNavigate, goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { gradingSelectionQuery } from '#lib/domain/grading-selection.js';
	import type { OralGradeReceipt, OralWorkspaceData } from '#lib/domain/oral-defense.js';
	import { oralSequence } from '#lib/grading/oral-sequence.js';
	import OralPassage from './OralPassage.svelte';
	import OralRoster from './OralRoster.svelte';
	import OralRubricNotice from './OralRubricNotice.svelte';
	import OralSchedule from './OralSchedule.svelte';

	let { data }: { data: OralWorkspaceData } = $props();
	let chooserHeading = $state<HTMLHeadingElement>();
	let notice = $state('');
	let samePassage = $state(0);
	const assessmentPath = (id: string) =>
		resolve('/enseignant/notation/[contextId]/soutenance/[assessmentId]', {
			contextId: data.contextId,
			assessmentId: id
		});
	const gridLink = $derived(
		`${resolve('/enseignant/notation')}?${gradingSelectionQuery({ academicYear: data.academicYear, classId: data.classId, moduleId: data.module.id, contextId: data.contextId })}`
	);
	const ids = $derived(data.participants.map((student) => student.id));
	const order = $derived(oralSequence(data, ids, page.url.searchParams.get('creneau')));
	const duration = $derived(Number(page.url.searchParams.get('duree')) || undefined);
	const key = $derived(
		JSON.stringify([
			data.contextId,
			data.assessment.id,
			ids,
			duration,
			page.url.searchParams.get('creneau'),
			samePassage
		])
	);
	afterNavigate(({ type, from, to }) => {
		if (type === 'goto' && from?.url.href === to?.url.href && ids.length) samePassage++;
	});
	const navigate = async (path: ResolvedPathname) => {
		try {
			await goto(path);
			notice = '';
			return true;
		} catch (cause) {
			if (!(cause instanceof Error && cause.message === 'navigation cancelled'))
				notice = 'Impossible d’ouvrir le passage. Réessayez.';
			return false;
		}
	};
	const open = async (studentIds: string[], durationMinutes?: number, slotId?: string) => {
		const search = new SvelteURLSearchParams();
		for (const id of studentIds) search.append('etudiant', id);
		if (slotId) search.set('creneau', slotId);
		if (durationMinutes) search.set('duree', String(durationMinutes));
		return navigate((assessmentPath(data.assessment.id) + (search.size ? `?${search}` : '')) as ResolvedPathname);
	};
	const nextPassage = async () => {
		const next = order.next;
		return next ? open(next.studentIds, next.durationMinutes, next.slotId) : false;
	};
	const finish = async (receipt: OralGradeReceipt, advance = false) => {
		const outcomes = [
			receipt.graded &&
				`${receipt.graded} note${receipt.graded > 1 ? 's' : ''} validée${receipt.graded > 1 ? 's' : ''}`,
			receipt.drafts && `${receipt.drafts} fiche${receipt.drafts > 1 ? 's' : ''} à reprendre`,
			receipt.absent &&
				`${receipt.absent} absence${receipt.absent > 1 ? 's' : ''} enregistrée${receipt.absent > 1 ? 's' : ''}`,
			receipt.updated &&
				`${receipt.updated} fiche${receipt.updated > 1 ? 's' : ''} mise${receipt.updated > 1 ? 's' : ''} à jour`
		].filter(Boolean);
		if (advance && order.next) {
			const advanced = await nextPassage();
			notice =
				outcomes.join(', ') + (advanced ? '. Passage suivant ouvert.' : '. Impossible d’ouvrir le passage suivant.');
			await refreshAll();
			return;
		}
		await goto(assessmentPath(data.assessment.id), { refreshAll: true, reset: false });
		notice = outcomes.length ? outcomes.join(', ') + '.' : 'Passage enregistré.';
		await tick();
		chooserHeading?.focus();
	};
</script>

<div class="oral-workspace flex min-w-0 flex-col" data-live={!!ids.length}>
	<header class="session-context">
		<div class="min-w-0">
			<Button href={gridLink} variant="ghost" size="sm" class="-ms-2"
				><ArrowLeftIcon aria-hidden="true" />Notation</Button
			>
			<h1 class="mt-1 text-2xl font-semibold tracking-tight wrap-anywhere">Mode soutenance</h1>
			<p class="mt-1 text-sm wrap-anywhere text-muted-foreground">
				{data.module.title} · {data.className} · {data.academicYear}
			</p>
		</div>
		<div class="flex max-w-full min-w-0 flex-col gap-1.5">
			{#if data.orals.length > 1}
				<Label for="oral-assessment">Soutenance à évaluer</Label>
				<NativeSelect.Root
					id="oral-assessment"
					class="w-full max-w-80"
					value={data.assessment.id}
					onchange={(event) => {
						const next = event.currentTarget.value;
						event.currentTarget.value = data.assessment.id;
						void navigate(assessmentPath(next));
					}}
				>
					{#each data.orals as oral (oral.id)}<NativeSelect.Option value={oral.id}>{oral.title}</NativeSelect.Option
						>{/each}
				</NativeSelect.Root>
			{:else}<p class="text-base font-semibold wrap-anywhere">{data.assessment.title}</p>{/if}
			{#if data.assessment.purpose === 'formative'}<p class="text-sm text-muted-foreground">
					Évaluation formative
				</p>{/if}
		</div>
	</header>
	{#if data.finalizedAt}<section class="grid gap-3 rounded-lg bg-card p-4">
			<h2 class="panel-title">Résultats finalisés</h2>
			<p>Rouvrez la notation de cette classe pour modifier la soutenance.</p>
			<Button href={gridLink} variant="outline" class="justify-self-start">Consulter les résultats</Button>
		</section>
	{:else if ids.length}
		{#if notice}<p role="status" class="text-sm">{notice}</p>{/if}
		{#key key}
			<OralPassage
				{data}
				{order}
				durationMinutes={duration}
				onfinish={finish}
				onnext={nextPassage}
				onpostponed={async () => {
					await open([]);
					await refreshAll();
					notice = 'Créneau reporté.';
				}}
			>
				{#snippet chooser()}
					<OralRoster roster={data.roster} initialIds={ids} onopen={open} />
					<Button variant="ghost" class="mt-2 min-h-11" onclick={() => open([])}>Revenir au choix des passages</Button>
				{/snippet}
			</OralPassage>
		{/key}
	{:else}
		{#if !data.assessment.lines.length}<OralRubricNotice {data} />{/if}
		<div class="chooser-layout">
			<section aria-labelledby="oral-chooser" class="chooser flex min-w-0 flex-col gap-4">
				<div>
					<h2
						id="oral-chooser"
						bind:this={chooserHeading}
						tabindex="-1"
						aria-describedby={notice ? 'oral-result' : undefined}
						class="panel-title"
					>
						Choisir un passage
					</h2>
					<p class="mt-1 text-sm text-muted-foreground">Sélectionnez une personne ou un groupe dans la classe.</p>
				</div>
				{#if notice}<p id="oral-result" role="status" class="rounded-control bg-muted px-3 py-2 text-sm font-medium">
						{notice}
					</p>{/if}
				{#key data.contextId + data.assessment.id}<OralRoster roster={data.roster} onopen={open} />{/key}
			</section>
			{#key data.contextId + data.assessment.id}<OralSchedule {data} onopen={open} />{/key}
		</div>
	{/if}
</div>

<style>
	.oral-workspace {
		gap: clamp(1rem, 2vw, 2rem);
	}
	.session-context {
		display: flex;
		min-width: 0;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: end;
		gap: 1rem;
	}
	.session-context h1 {
		font: 650 clamp(2rem, 3.5vw, 3.5rem)/1.08 var(--font-ui);
		letter-spacing: -0.035em;
	}
	.oral-workspace[data-live='true'] .session-context {
		align-items: center;
	}
	.oral-workspace[data-live='true'] .session-context h1 {
		font-family: var(--font-ui);
		font-size: 1.12rem;
		font-weight: 650;
		letter-spacing: -0.01em;
	}
	.chooser-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.25rem;
		align-items: start;
	}
	.chooser {
		border-top: 1px solid var(--border);
	}
	.chooser :global(.panel-title) {
		font: 620 clamp(1.2rem, 1.8vw, 1.55rem)/1.2 var(--font-ui);
	}
	@container assessment-live (min-width: 48rem) {
		.chooser-layout {
			grid-template-columns: minmax(0, 1.55fr) minmax(15rem, 0.75fr);
			gap: clamp(1.25rem, 3vw, 3rem);
		}
		.chooser-layout:has(> :global(details[open])) {
			grid-template-columns: minmax(16rem, 0.8fr) minmax(0, 1.3fr);
		}
	}
	@container oral-chooser (min-width: 28rem) {
		.chooser :global(.roster-list) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 1rem;
		}
		.chooser :global(.roster-list > div) {
			border-bottom: 1px solid var(--border);
		}
	}
	.oral-workspace :global([data-slot='native-select']) {
		min-height: 2.75rem;
	}
	.oral-workspace {
		container: assessment-live / inline-size;
	}
	.chooser {
		container: oral-chooser / inline-size;
		padding: 1rem;
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
	}
	.session-context h1 {
		font-weight: 650;
	}
</style>
