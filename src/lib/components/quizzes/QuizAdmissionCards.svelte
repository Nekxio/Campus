<script lang="ts">
	import { onMount } from 'svelte';
	import CopyButton from '#lib/components/shared/CopyButton.svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import { z } from 'zod';
	import QuizRoomAccessAction from './QuizRoomAccessAction.svelte';
	import { quizAccessCodeSchema, formatQuizAccessCode } from '#lib/domain/quiz-admission.js';
	import { studentRosterMarker } from '#lib/domain/roster-import.js';
	import type { QuizTeacherProjection } from '#lib/domain/quiz-session.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { localSearch } from '#lib/teaching/workspace-search.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';

	let {
		endpoint,
		participants,
		personalLink
	}: {
		endpoint: string;
		participants: QuizTeacherProjection['participants'];
		personalLink: (code: string) => string;
	} = $props();
	let open = $state(false);
	let title = $state<HTMLElement | null>(null);
	let interactive = $state(false);
	onMount(() => {
		interactive = true;
		return () => request?.abort();
	});
	let request = $state.raw<AbortController | null>(null);
	let message = $state('');
	let codes = $state.raw<{ id: string; code: string }[]>([]);
	let query = $state('');
	let searchInput = $state<HTMLInputElement | null>(null);
	const rows = $derived.by(() => {
		if (!codes.length) return [];
		const waiting = new Map(
			participants.filter(({ status }) => status === 'not_joined').map((person) => [person.id, person])
		);
		return codes.flatMap((entry) => {
			const person = waiting.get(entry.id);
			return person ? [{ ...entry, name: person.name, marker: studentRosterMarker(entry.id) }] : [];
		});
	});
	const matches = $derived(localSearch(query));
	const visible = $derived(rows.filter((row) => matches(row.name + ' ' + row.marker)));
	const load = async () => {
		const current = new AbortController();
		request = current;
		codes = [];
		message = '';
		try {
			const response = await fetch(endpoint + '/admissions', {
				method: 'POST',
				signal: AbortSignal.any([current.signal, AbortSignal.timeout(15000)]),
				credentials: 'same-origin',
				cache: 'no-store',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ purpose: 'distribution' })
			});
			if (!response.ok) throw new Error();
			const result = z
				.strictObject({ codes: z.array(z.strictObject({ id: z.uuid(), code: quizAccessCodeSchema })) })
				.parse(await response.json());
			if (request === current) codes = result.codes;
		} catch {
			if (request === current) message = 'Les codes n’ont pas pu être chargés.';
		} finally {
			if (request === current) request = null;
		}
	};
</script>

<Dialog.Root
	bind:open
	onOpenChange={(value) => {
		if (value) void load();
		else {
			request?.abort();
			request = null;
			codes = [];
			query = '';
		}
	}}
>
	<DialogPrimitive.Trigger>
		{#snippet child({ props })}
			<QuizRoomAccessAction {...props} label="Afficher les codes individuels" disabled={!interactive}>
				<KeyRoundIcon aria-hidden="true" />
			</QuizRoomAccessAction>
		{/snippet}
	</DialogPrimitive.Trigger>
	<Dialog.Content
		class="flex max-h-[85dvh] flex-col overflow-hidden sm:max-w-2xl"
		onOpenAutoFocus={(event) => {
			event.preventDefault();
			title?.focus();
		}}
	>
		<Dialog.Header
			><Dialog.Title bind:ref={title} tabindex={-1}>Codes individuels</Dialog.Title>
			<Dialog.Description>Chaque code est personnel. Seuls les étudiants à admettre figurent ici.</Dialog.Description>
		</Dialog.Header>
		{#if request}<p role="status">Chargement des codes…</p>
		{:else if message}<p role="alert">{message}</p>
			<Button variant="outline" onclick={load}>Réessayer</Button>
		{:else if rows.length}
			<label class="grid gap-2 font-medium">
				Rechercher un étudiant
				<Input type="search" bind:ref={searchInput} bind:value={query} placeholder="Nom ou repère" autocomplete="off" />
			</label>
			<p role="status" class="text-sm text-muted-foreground">
				{visible.length
					? `${visible.length} sur ${rows.length} code${rows.length > 1 ? 's' : ''}`
					: 'Aucun étudiant pour cette recherche.'}
			</p>
			{#if !visible.length}
				<Button
					variant="link"
					onclick={() => {
						query = '';
						searchInput?.focus();
					}}>Effacer la recherche</Button
				>
			{/if}
			<ul class="min-h-0 divide-y overflow-y-auto px-1">
				{#each visible as row (row.id)}
					<li class="code-row">
						<div class="min-w-0">
							<span class="font-medium wrap-anywhere">{row.name}</span>
							<p class="text-xs text-muted-foreground">Repère {row.marker}</p>
						</div>
						<span class="private-code">{formatQuizAccessCode(row.code)}</span>
						<CopyButton
							value={personalLink(row.code)}
							label="Copier le lien"
							accessibleLabel={`Copier le lien de ${row.name}, repère ${row.marker}`}
							size="sm"
							variant="outline"
							failure="Copie impossible. Remettez le code affiché à cet étudiant."
						/>
					</li>
				{/each}
			</ul>
		{:else}<p role="status">Tous les étudiants attendus ont rejoint la salle.</p>{/if}
		<Dialog.Footer>
			<DialogPrimitive.Close>
				{#snippet child({ props })}
					<Button {...props} variant="outline">Fermer</Button>
				{/snippet}
			</DialogPrimitive.Close>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<style>
	.code-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 10rem);
		align-items: center;
		gap: 0.45rem 1rem;
		padding: 0.8rem 0;
	}
	.code-row :global([role='alert']) {
		grid-column: 1/-1;
	}
	.private-code {
		font-family: ui-monospace, monospace;
		font-size: 0.95rem;
		letter-spacing: 0.045em;
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	@media (width < 40rem) {
		.code-row {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.code-row > div:first-child {
			grid-column: 1/-1;
		}
		.private-code {
			font-size: 0.9rem;
		}
	}
	@media (width < 23rem) {
		.code-row {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
