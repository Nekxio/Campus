<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import {
		quizDraftReceiptSchema,
		quizLineBindingSchema,
		type QuizDraft,
		type QuizLineBinding
	} from '#lib/domain/quiz-content.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import type { QuizWorkspaceData } from '#lib/quizzes/teacher-data.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	let { data, quiz, onclose }: { data: QuizWorkspaceData; quiz: QuizDraft; onclose: () => void } = $props();
	const choices = $derived.by(() => {
		const sections = data.rubric.assessments.filter((entry) => entry.kind === 'quiz' && entry.purpose === 'graded');
		const lines = sections.flatMap((section) =>
			section.lines
				.filter(
					(line) =>
						line.maxPoints === quiz.content.questions.length &&
						!data.quizzes.some((entry) => entry.contextId === quiz.contextId && entry.lineId === line.id)
				)
				.map((line) => ({
					id: line.id,
					section: section.id,
					line: line.id as string | null,
					label: section.title + ' · ' + line.label
				}))
		);
		return [
			...lines,
			...(sections.length
				? sections.map((section) => ({
						id: section.id,
						section: section.id,
						line: null,
						label: 'Créer une ligne dans « ' + section.title + ' »'
					}))
				: [{ id: 'new', section: null, line: null, label: 'Créer une section Quiz et sa première ligne' }])
		];
	});
	let selection = $state(untrack(() => choices[0].id));
	let captured = $state.raw<QuizLineBinding | null>(null);
	let pending = $state(false);
	let conflict = $state(false);
	let message = $state('');
	const adapter = zod4Client(quizLineBindingSchema);
	const form = superForm(
		defaults(
			untrack(() => ({
				quizId: quiz.id,
				moduleId: quiz.moduleId,
				expectedRevision: quiz.revision,
				requestId: '',
				expectedRubricRevision: data.rubric.module.revision,
				assessmentId: null,
				lineId: null
			})),
			adapter
		),
		{
			dataType: 'json',
			validators: adapter,
			applyAction: 'never',
			invalidateAll: false,
			resetForm: false,
			taintedMessage: false
		}
	);
	const transport = createFormActionTransport(form);
	const save = async (event: SubmitEvent) => {
		event.preventDefault();
		const choice = choices.find((entry) => entry.id === selection);
		if (!choice || pending || conflict) return;
		captured ??= {
			quizId: quiz.id,
			moduleId: quiz.moduleId,
			expectedRevision: quiz.revision,
			requestId: crypto.randomUUID(),
			expectedRubricRevision: data.rubric.module.revision,
			assessmentId: choice.section,
			lineId: choice.line
		};
		const command = captured;
		pending = true;
		message = '';
		try {
			await transport.submit(
				resolve('/enseignant/modules/[moduleId]/quiz', { moduleId: quiz.moduleId }) + '?/bindLine',
				command,
				(value) => {
					const receipt = quizDraftReceiptSchema.parse(value);
					if (
						receipt.quizId !== quiz.id ||
						receipt.requestId !== command.requestId ||
						receipt.revision !== command.expectedRevision + 1
					)
						throw new Error('Invalid quiz receipt.');
					return receipt;
				}
			);
			window.location.reload();
		} catch (cause) {
			message = cause instanceof Error ? cause.message : 'Rattachement non confirmé.';
			if (cause instanceof TeachingRequestError && cause.decodedServerError && cause.status < 500) {
				captured = null;
				conflict = cause.status === 409;
			}
		} finally {
			pending = false;
		}
	};
</script>

<Dialog.Root
	open
	onOpenChange={(open) => {
		if (!open && !pending && !captured) onclose();
	}}
>
	<Dialog.Content>
		<Dialog.Header
			><Dialog.Title>Préparer la notation</Dialog.Title><Dialog.Description
				>« {quiz.content.title} » comporte {quiz.content.questions.length} question{quiz.content.questions.length > 1
					? 's'
					: ''}. Sa ligne vaut {quiz.content.questions.length} point{quiz.content.questions.length > 1
					? 's'
					: ''}.</Dialog.Description
			></Dialog.Header
		>
		<form method="POST" class="grid gap-4" use:transport.enhance onsubmit={transport.handleSubmit(save)}>
			<label for="quiz-binding-choice" class="text-sm font-medium">Ligne du barème</label>
			<NativeSelect.Root
				id="quiz-binding-choice"
				class="w-full"
				bind:value={selection}
				disabled={pending || !!captured || conflict}
			>
				{#each choices as choice (choice.id)}<NativeSelect.Option value={choice.id}>{choice.label}</NativeSelect.Option
					>{/each}
			</NativeSelect.Root>
			{#if !choices.find((choice) => choice.id === selection)?.line}<p class="text-sm text-muted-foreground">
					La nouvelle ligne portera le titre du quiz. Les notes déjà saisies dans cette section devront être
					revérifiées.
				</p>{/if}
			{#if message}<p role="alert" class="text-sm text-destructive">{message}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="outline" disabled={pending || !!captured} onclick={onclose}>Annuler</Button>
				{#if conflict}<Button type="button" onclick={() => window.location.reload()}>Actualiser la bibliothèque</Button
					>{:else}<Button type="submit" disabled={pending}
						>{pending ? 'Enregistrement…' : captured ? 'Réessayer' : 'Associer au quiz'}</Button
					>{/if}
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
