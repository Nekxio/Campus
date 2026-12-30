<script lang="ts">
	import { onMount } from 'svelte';
	import { localSearch } from '#lib/teaching/workspace-search.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { goto } from '$app/navigation';
	import type { ResolvedPathname } from '$app/types';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';

	let {
		id,
		title,
		navigationLabel,
		choiceLabel,
		entries,
		current,
		disabled = false
	}: {
		id: string;
		title: string;
		navigationLabel: string;
		choiceLabel: string;
		entries: { key: string; label: string; detail?: string; href: string }[];
		current: number;
		disabled?: boolean;
	} = $props();

	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	let query = $state('');
	let searchInput = $state<HTMLInputElement | null>(null);
	const matches = $derived(localSearch(query));
	const visibleEntries = $derived(
		entries
			.map((entry, index) => ({ entry, index }))
			.filter(({ entry }) => matches(entry.label + ' ' + (entry.detail ?? '')))
	);
	const choose = (event: Event & { currentTarget: HTMLSelectElement }) => {
		const entry = entries[Number(event.currentTarget.value)];
		event.currentTarget.value = String(current);
		if (entry) void goto(entry.href as ResolvedPathname);
	};
</script>

<nav class="file-index" aria-label={navigationLabel}>
	<div class="file-select">
		<Field.Field>
			<Field.FieldLabel for={id}>{choiceLabel}</Field.FieldLabel>
			<NativeSelect.Root
				{id}
				class="min-h-11 w-full"
				disabled={!ready || disabled || !entries.length}
				value={String(current)}
				onchange={choose}
			>
				{#if current < 0}<NativeSelect.Option value="-1" disabled>Fiche actuelle</NativeSelect.Option>{/if}
				{#each entries as entry, index (entry.key)}<NativeSelect.Option value={String(index)}
						>{entry.label}{entry.detail ? ' · ' + entry.detail : ''}</NativeSelect.Option
					>{/each}
			</NativeSelect.Root>
		</Field.Field>
	</div>
	<div class="file-list">
		<h2>{title}<span aria-hidden="true" class="index-count">{entries.length}</span></h2>
		{#if entries.length > 8}<div class="index-filter">
				<Input
					type="search"
					bind:ref={searchInput}
					bind:value={query}
					aria-label="Rechercher dans l’index"
					placeholder="Rechercher…"
				/>
				<p role="status" class="sr-only">{visibleEntries.length} sur {entries.length} fiches</p>
			</div>{/if}
		<ul>
			{#each visibleEntries as { entry, index } (entry.key)}
				<li>
					<Button
						variant="ghost"
						href={entry.href}
						{disabled}
						aria-current={index === current ? 'page' : undefined}
						class="file-link"
					>
						<span
							>{entry.label}{#if entry.detail}<small>{entry.detail}</small>{/if}</span
						>
						{#if index === current}<ChevronRightIcon aria-hidden="true" />{/if}
					</Button>
				</li>
			{:else}<li class="index-empty">
					Aucune fiche trouvée.
					{#if entries.length > 8 && query}
						<Button
							variant="link"
							onclick={() => {
								query = '';
								searchInput?.focus();
							}}>Effacer la recherche</Button
						>
					{/if}
				</li>{/each}
		</ul>
	</div>
</nav>

<style>
	.file-index {
		min-width: 0;
	}
	.file-select {
		max-width: 28rem;
	}
	.file-list {
		display: none;
	}
	@container assessment-desk (min-width: 61rem) {
		.file-select {
			display: none;
		}
		.file-list {
			display: block;
		}
		.file-list h2 {
			font-size: 1rem;
			font-weight: 650;
			margin-bottom: 0.5rem;
		}
		ul {
			display: grid;
			gap: 0.12rem;
			margin: 0;
			padding: 0;
			list-style: none;
		}
		.file-list :global(.file-link) {
			display: flex;
			justify-content: space-between;
			text-align: left;
			width: 100%;
			min-height: 2.75rem;
			height: auto;
			padding: 0.45rem 0.6rem;
			white-space: normal;
			line-height: 1.3;
		}
		.file-list :global(.file-link[aria-current='page']) {
			background: var(--accent);
			color: var(--accent-foreground);
			font-weight: 650;
		}
		.file-list :global(.file-link span) {
			min-width: 0;
			overflow-wrap: anywhere;
		}
		.file-list small {
			display: block;
			font-size: 0.75rem;
			color: var(--muted-foreground);
			font-weight: 400;
			margin-top: 0.18rem;
		}
	}
	.file-list :global(.file-link) {
		gap: 0.5rem;
	}
	.file-list :global(.file-link > span) {
		flex: 1;
	}
	.index-filter {
		margin-bottom: 0.45rem;
	}
	.index-count {
		font-size: 0.75rem;
		color: var(--muted-foreground);
		font-weight: 500;
		float: right;
	}
	.index-empty {
		font-size: 0.875rem;
		color: var(--muted-foreground);
		padding: 0.5rem;
	}
</style>
