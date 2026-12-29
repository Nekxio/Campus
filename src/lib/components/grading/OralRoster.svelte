<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { localSearch } from '#lib/teaching/workspace-search.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import type { OralWorkspaceData } from '#lib/domain/oral-defense.js';

	let {
		roster,
		initialIds = [],
		onopen,
		busy = false
	}: {
		roster: OralWorkspaceData['roster'];
		initialIds?: string[];
		onopen: (ids: string[], durationMinutes?: number) => void;
		busy?: boolean;
	} = $props();
	let query = $state('');
	let searchInput = $state<HTMLInputElement | null>(null);
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	let selected = $state<string[]>(untrack(() => [...initialIds]));
	const matches = $derived(localSearch(query));
	const matching = $derived(roster.filter((student) => matches(student.name)));
	const chosen = $derived(roster.filter((student) => selected.includes(student.id)));
	const hiddenCount = $derived(chosen.filter((student) => !matches(student.name)).length);
	const toggle = (id: string, checked: boolean) => {
		selected = checked ? [...selected, id] : selected.filter((item) => item !== id);
	};
</script>

<div class="roster flex min-w-0 flex-col gap-3">
	{#if roster.length}
		<div class="flex flex-col gap-2">
			<Label for="oral-search">Rechercher un étudiant</Label>
			<Input
				id="oral-search"
				bind:ref={searchInput}
				type="search"
				disabled={!ready || busy}
				bind:value={query}
				class="h-11 text-base"
			/>
			<p class="text-sm text-muted-foreground" role="status">
				{matching.length} sur {roster.length} étudiant{roster.length > 1 ? 's' : ''}
			</p>
		</div>
		<fieldset class="min-w-0">
			<legend class="sr-only">Étudiants du passage</legend>
			<div class="roster-list">
				{#each matching as student (student.id)}
					<div
						class="relative flex min-h-11 items-center gap-3 px-2 hover:bg-muted has-aria-checked:bg-accent has-aria-checked:text-accent-foreground"
					>
						<Checkbox
							disabled={!ready || busy}
							id={`oral-choice-${student.id}`}
							checked={selected.includes(student.id)}
							onCheckedChange={(checked) => toggle(student.id, checked)}
						/>
						<Label
							for={`oral-choice-${student.id}`}
							class="min-h-11 min-w-0 grow cursor-pointer self-stretch py-3 leading-snug wrap-anywhere"
							>{student.name}</Label
						>
					</div>
				{:else}
					<p class="py-4 text-sm text-muted-foreground">Aucun étudiant pour cette recherche.</p>
					<Button
						variant="link"
						disabled={!ready || busy}
						onclick={() => {
							query = '';
							searchInput?.focus();
						}}>Effacer la recherche</Button
					>
				{/each}
			</div>
		</fieldset>
		<div class="selection flex flex-wrap items-center justify-between gap-2">
			<p class="min-w-0 flex-1 basis-full text-sm wrap-anywhere text-muted-foreground" role="status">
				{selected.length === 0
					? 'Aucun étudiant sélectionné'
					: `${selected.length} étudiant${selected.length > 1 ? 's' : ''} sélectionné${selected.length > 1 ? 's' : ''}`}
				{#if chosen.length}
					{#if hiddenCount}
						· {hiddenCount} hors recherche
					{/if}
					<span class="block font-medium text-foreground">{chosen.map((student) => student.name).join(' · ')}</span>
				{/if}
			</p>
			{#if chosen.length}
				<Button
					variant="ghost"
					class="min-h-11 grow"
					disabled={busy}
					onclick={() => {
						selected = [];
						searchInput?.focus();
					}}>Effacer la sélection</Button
				>
			{/if}
			<Button
				type="button"
				class="min-h-11 grow"
				disabled={!ready || busy || !selected.length}
				onclick={() => onopen(selected)}>Ouvrir le passage</Button
			>
		</div>
	{:else}
		<p class="text-sm text-muted-foreground">La classe ne compte encore aucun étudiant.</p>
	{/if}
</div>

<style>
	.roster-list {
		max-height: min(24rem, 48dvh);
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}
	.roster-list > div + div {
		border-top: 1px solid var(--border);
	}
	@container oral-chooser (min-width: 28rem) {
		.roster-list {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 1rem;
		}
		.roster-list > div:nth-child(2) {
			border-top: 0;
		}
	}
	@media (max-height: 30rem) {
		.roster-list {
			max-height: max(8rem, 55dvh);
			overscroll-behavior: auto;
		}
	}
	@container oral-chooser (min-width: 42rem) {
		.roster {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(14rem, 27%);
			column-gap: 2rem;
			align-items: start;
		}
		.selection {
			grid-column: 2;
			grid-row: 1/3;
			flex-direction: column;
			align-items: stretch;
			padding: 0.875rem;
			background: var(--card);
			border: 1px solid var(--border);
			border-radius: var(--radius-lg);
		}
		.selection > p {
			flex: auto;
		}
	}
</style>
