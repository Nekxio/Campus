<script lang="ts">
	import { resolve } from '$app/paths';
	import type { z } from 'zod';
	import { Button } from '#lib/components/ui/button/index.js';
	import { consentLabels, consentStatus, quizEmailError, quizEmailProofSchema } from '#lib/domain/quiz-email.js';
	import { studentRosterMarker } from '#lib/domain/roster-import.js';
	import type { ClassDetail } from '#lib/teaching/types.js';

	let { record }: { record: ClassDetail } = $props();
	const endpoint = $derived(resolve('/api/teaching/classes/[classId]/quiz-email', { classId: record.id }));
	let proof = $state.raw<z.infer<typeof quizEmailProofSchema>>();
	let proofStudent = $state('');
	let proofState = $state('');
	let message = $state('');
	let busy = $state(false);
	const statuses = $derived(Object.values(record.quizEmailStatuses ?? {}));
	const withAgreement = $derived(
		statuses.filter(({ status, suppressed }) => status === 'confirmed' && !suppressed).length
	);

	const loadProof = async () => {
		busy = true;
		message = '';
		try {
			const response = await fetch(endpoint);
			if (!response.ok)
				throw new Error(quizEmailError.safeParse(await response.json()).data?.message ?? 'Action indisponible.');
			proof = quizEmailProofSchema.parse(await response.json());
		} catch (cause) {
			message = cause instanceof Error ? cause.message : 'Action indisponible.';
		} finally {
			busy = false;
		}
	};
	const date = (value: number) => new Date(value).toLocaleString('fr-FR');
</script>

<details class="mt-4 rounded-lg border px-3">
	<summary class="min-h-11 cursor-pointer py-2.5 font-medium"
		>E-mails de quiz · {withAgreement} sur {record.students.length} avec accord</summary
	>
	<div class="grid gap-3 pb-3">
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" onclick={loadProof} disabled={busy}>Consulter les accords</Button>
		</div>
		{#if proof}
			<div class="grid gap-2">
				<label class="grid gap-1 text-sm">
					Historique des accords
					<select class="min-h-10 rounded-md border bg-background px-2" bind:value={proofStudent}>
						<option value="">Toute la classe</option>
						{#each record.students as student (student.id)}
							<option value={student.id}>{student.name} · {studentRosterMarker(student.id)}</option>
						{/each}
					</select>
				</label>
				<label class="grid gap-1 text-sm">
					Statut de l’accord
					<select class="min-h-10 rounded-md border bg-background px-2" bind:value={proofState}>
						<option value="">Tous les statuts</option>
						<option value="confirmed">{consentLabels.confirmed}</option>
						<option value="unsubscribed">{consentLabels.unsubscribed}</option>
					</select>
				</label>
				<div class="grid max-h-72 gap-2 overflow-y-auto">
					{#each proof.filter((item) => (!proofStudent || item.studentId === proofStudent) && (!proofState || consentStatus(item, Date.now()) === proofState)) as item (item.studentId + '/' + item.requestedAt)}
						<p class="text-sm">
							{item.email} · {consentLabels[consentStatus(item, Date.now())]} · demandé le {date(item.requestedAt)}
							{#if item.withdrawnAt !== null}
								· retiré le {date(item.withdrawnAt)}{/if}
						</p>
					{:else}
						<p class="text-sm text-muted-foreground">Aucun accord enregistré.</p>
					{/each}
				</div>
				<Button variant="outline" href={endpoint} download="accords-quiz.json">Exporter les preuves JSON</Button>
			</div>
		{/if}
		<p class="text-sm" role="status">{message}</p>
	</div>
</details>
