<script lang="ts">
	import { onMount, untrack } from 'svelte';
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
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	let selected = $state<string[]>(untrack(() => [...initialIds]));
	const normalize = (value: string) => value.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '').trim();
	const matching = $derived(roster.filter((student) => normalize(student.name).includes(normalize(query))));
	const toggle = (id: string, checked: boolean) => {
		selected = checked ? [...selected, id] : selected.filter((item) => item !== id);
	};
</script>

<div class="flex min-w-0 flex-col gap-3">
	{#if roster.length}
		<div class="flex flex-col gap-2">
			<Label for="oral-search">Rechercher un étudiant</Label>
			<Input
				id="oral-search"
				type="search"
				disabled={!ready || busy}
				bind:value={query}
				placeholder="Nom de l’étudiant"
				class="h-11 text-base"
			/>
		</div>
		<fieldset class="min-w-0">
			<legend class="sr-only">Étudiants du passage</legend>
			<div class="roster-list divide-y border-y">
				{#each matching as student (student.id)}
					<div class="relative flex min-h-11 items-center gap-3 px-1">
						<Checkbox
							disabled={!ready || busy}
							id={`oral-choice-${student.id}`}
							checked={selected.includes(student.id)}
							onCheckedChange={(checked) => toggle(student.id, checked)}
						/>
						<Label
							for={`oral-choice-${student.id}`}
							class="min-w-0 grow cursor-pointer self-stretch py-3 leading-snug wrap-anywhere">{student.name}</Label
						>
					</div>
				{:else}
					<p class="py-4 text-sm text-muted-foreground">Aucun étudiant pour cette recherche.</p>
				{/each}
			</div>
		</fieldset>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<p class="text-sm text-muted-foreground" role="status">
				{selected.length === 0
					? 'Aucun étudiant sélectionné'
					: `${selected.length} étudiant${selected.length > 1 ? 's' : ''} sélectionné${selected.length > 1 ? 's' : ''}`}
			</p>
			<Button
				type="button"
				class="min-h-11"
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
</style>
