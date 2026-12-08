<script lang="ts">
	import { z } from 'zod';
	import { quizAccessCodeSchema, formatQuizAccessCode } from '#lib/domain/quiz-admission.js';
	import { studentRosterMarker } from '#lib/domain/roster-import.js';
	import type { QuizTeacherProjection } from '#lib/domain/quiz-session.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';

	let {
		endpoint,
		participants,
		copyLink
	}: {
		endpoint: string;
		participants: QuizTeacherProjection['participants'];
		copyLink: (code: string) => Promise<void>;
	} = $props();
	let open = $state(false);
	let loading = $state(false);
	let message = $state('');
	let codes = $state.raw<{ id: string; code: string }[]>([]);
	let copied = $state<string | null>(null);
	let copyFailed = $state(false);
	const rows = $derived(
		codes.flatMap((entry) => {
			const person = participants.find(({ id, status }) => id === entry.id && status === 'not_joined');
			return person ? [{ ...entry, name: person.name }] : [];
		})
	);
	const load = async () => {
		open = true;
		loading = true;
		codes = [];
		copied = null;
		copyFailed = false;
		message = '';
		try {
			const response = await fetch(endpoint + '/admissions', {
				method: 'POST',
				credentials: 'same-origin',
				cache: 'no-store',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ purpose: 'distribution' })
			});
			if (!response.ok) throw new Error();
			const result = z
				.strictObject({ codes: z.array(z.strictObject({ id: z.uuid(), code: quizAccessCodeSchema })) })
				.parse(await response.json());
			if (open) codes = result.codes;
		} catch {
			message = 'Les codes n’ont pas pu être chargés.';
		} finally {
			loading = false;
		}
	};
</script>

<Button variant="outline" size="sm" disabled={loading} onclick={load}>Distribuer les codes</Button>
<Dialog.Root
	bind:open
	onOpenChange={(value) => {
		if (!value) codes = [];
	}}
>
	<Dialog.Content class="flex max-h-[85dvh] flex-col overflow-hidden">
		<Dialog.Header
			><Dialog.Title>Distribuer les codes individuels</Dialog.Title>
			<Dialog.Description
				>Remettez à chaque étudiant son code ou son lien personnel. Les étudiants déjà admis disparaissent de la liste.</Dialog.Description
			>
		</Dialog.Header>
		{#if loading}<p role="status">Chargement des codes…</p>
		{:else if message}<p role="alert">{message}</p>
			<Button variant="outline" onclick={load}>Réessayer</Button>
		{:else if rows.length}
			<ul class="min-h-0 divide-y overflow-y-auto">
				{#each rows as row (row.id)}
					<li class="flex flex-wrap items-center justify-between gap-2 py-3">
						<div class="min-w-0">
							<span class="font-medium wrap-anywhere">{row.name}</span>
							<p class="text-xs text-muted-foreground">Repère {studentRosterMarker(row.id)}</p>
							<span class="font-mono tracking-wider">{formatQuizAccessCode(row.code)}</span>
						</div>
						<Button
							variant="outline"
							size="sm"
							onclick={async () => {
								try {
									copyFailed = false;
									await copyLink(row.code);
									copied = row.id;
								} catch {
									copyFailed = true;
								}
							}}
							>{copied === row.id ? 'Lien copié' : 'Copier le lien'}<span class="sr-only">
								de {row.name}, repère {studentRosterMarker(row.id)}</span
							></Button
						>
					</li>
				{/each}
			</ul>
		{:else}<p role="status">Tous les étudiants attendus ont rejoint la salle.</p>{/if}
		{#if copyFailed}<p role="alert" class="text-sm text-destructive">
				La copie du lien est indisponible. Remettez le code affiché.
			</p>{/if}
		<Dialog.Footer
			><Button
				variant="outline"
				onclick={() => {
					codes = [];
					open = false;
				}}>Fermer</Button
			></Dialog.Footer
		>
	</Dialog.Content>
</Dialog.Root>
