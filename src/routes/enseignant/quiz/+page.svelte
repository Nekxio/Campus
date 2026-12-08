<script lang="ts">
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import type { PageProps } from './$types';
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import CodeBlock from '#lib/components/shared/CodeBlock.svelte';
	import { quizDraftSchema, type QuizDraft } from '#lib/domain/quiz-content.js';
	import { formatDurationSeconds } from '#lib/teaching/duration.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import Library from '@lucide/svelte/icons/library';
	import Plus from '@lucide/svelte/icons/plus';
	import Copy from '@lucide/svelte/icons/copy';

	let { data }: PageProps = $props();
	let query = $state('');
	let year = $state('');
	let archive = $state('all');
	let destination = $state('');
	let sourceId = $state('');
	let choosing = $state(false);
	let reading = $state(false);
	let selected = $state.raw<PageProps['data']['quizzes'][number] | null>(null);
	let preview = $state.raw<Promise<QuizDraft> | null>(null);
	const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
	const activeContexts = $derived(new Set(data.courses.map((course) => course.contextId)));
	const isArchived = (quiz: PageProps['data']['quizzes'][number]) =>
		quiz.archived || !activeContexts.has(quiz.contextId);
	const visible = $derived(
		data.quizzes.filter(
			(quiz) =>
				(!year || quiz.year === year) &&
				(archive === 'all' || isArchived(quiz) === (archive === 'archive')) &&
				normalize(quiz.title + ' ' + quiz.course + ' ' + quiz.className).includes(normalize(query.trim()))
		)
	);
	const years = $derived([...new Set(data.quizzes.map((quiz) => quiz.year))].sort().reverse());
	const course = $derived(data.courses.find((item) => item.contextId === destination));
	const workspace = (moduleId: string, contextId: string, parameters: Record<string, string>) =>
		(resolve('/enseignant/modules/[moduleId]/quiz', { moduleId }) +
			'?' +
			new URLSearchParams({ contexte: contextId, ...parameters })) as ResolvedPathname;
	const choose = (source = '', contextId = '') => {
		sourceId = source;
		destination =
			data.courses.find((item) => item.contextId === contextId)?.contextId ?? data.courses[0]?.contextId ?? '';
		choosing = true;
	};
	const read = async (id: string) => {
		const response = await fetch(resolve('/api/teaching/quizzes/[quizId]', { quizId: id }), { cache: 'no-store' });
		if (!response.ok) throw new Error('Quiz unavailable');
		return quizDraftSchema.parse(await response.json());
	};
	const consult = (quiz: PageProps['data']['quizzes'][number]) => {
		selected = quiz;
		preview = read(quiz.id);
		reading = true;
	};
</script>

<PageHead title="Bibliothèque de quiz" description="Préparer, réutiliser et lancer les quiz des cours." />
<section class="mx-auto page-sections w-full max-w-6xl">
	<header class="flex flex-wrap items-end justify-between gap-4">
		<div>
			<h1 class="page-title">Bibliothèque de quiz</h1>
			<p class="mt-2 text-sm text-muted-foreground">
				Retrouvez les questions de vos cours et préparez leur prochaine utilisation.
			</p>
		</div>
		<Button onclick={() => choose()} disabled={!data.courses.length}
			><Plus data-icon="inline-start" />Créer un quiz</Button
		>
	</header>
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(12rem,1fr)_auto_auto]">
		<label class="col-span-2 grid gap-2 text-sm font-medium sm:col-span-1"
			>Rechercher<Input type="search" bind:value={query} placeholder="Titre, cours ou classe" /></label
		>
		<label class="grid gap-2 text-sm font-medium"
			>Année<NativeSelect.Root class="w-full" bind:value={year}
				><NativeSelect.Option value="">Toutes</NativeSelect.Option>{#each years as item (item)}<NativeSelect.Option
						value={item}>{item}</NativeSelect.Option
					>{/each}</NativeSelect.Root
			></label
		>
		<label class="grid gap-2 text-sm font-medium"
			>État<NativeSelect.Root class="w-full" bind:value={archive}
				><NativeSelect.Option value="active">Actifs</NativeSelect.Option><NativeSelect.Option value="archive"
					>Archivés</NativeSelect.Option
				><NativeSelect.Option value="all">Tous</NativeSelect.Option></NativeSelect.Root
			></label
		>
	</div>
	{#if visible.length}
		<ul class="divide-y rounded-xl border bg-card">
			{#each visible as quiz (quiz.id)}
				{@const active = activeContexts.has(quiz.contextId)}
				<li
					id={'quiz-' + quiz.id}
					tabindex="-1"
					class="flex min-w-0 flex-wrap items-center justify-between gap-3 p-4 sm:p-5"
				>
					<div class="min-w-0">
						<h2 class="font-semibold wrap-anywhere">{quiz.title}</h2>
						<p class="mt-1 text-sm text-muted-foreground">{quiz.course} · {quiz.className} · {quiz.year}</p>
						<p class="mt-1 text-sm text-muted-foreground">
							{quiz.count} question{quiz.count > 1 ? 's' : ''} · {isArchived(quiz)
								? 'Archivé'
								: quiz.needsReview
									? 'À vérifier'
									: quiz.lineId
										? 'Notation associée'
										: 'Notation à préparer'}
						</p>
					</div>
					<div class="flex flex-wrap gap-2">
						<Button
							variant="outline"
							size="sm"
							disabled={!data.courses.length}
							onclick={() => choose(quiz.id, quiz.contextId)}
							><Copy data-icon="inline-start" />Dupliquer<span class="sr-only"> {quiz.title}</span></Button
						>
						{#if active}<Button
								size="sm"
								variant="outline"
								href={workspace(quiz.moduleId, quiz.contextId, { quiz: quiz.id })}
								>Consulter<span class="sr-only"> {quiz.title}</span></Button
							>
							{#if quiz.roomId}<Button size="sm" href={resolve('/enseignant/quiz/[runId]', { runId: quiz.roomId })}
									>{quiz.roomStatus === 'closed' ? 'Voir les résultats' : 'Voir la salle'}</Button
								>
							{:else if !quiz.archived}<Button
									size="sm"
									href={(workspace(
										quiz.moduleId,
										quiz.contextId,
										quiz.needsReview ? { quiz: quiz.id } : quiz.lineId ? { ouvrir: quiz.id } : { notation: quiz.id }
									) +
										'#quiz-' +
										quiz.id) as ResolvedPathname}
									>{quiz.needsReview
										? 'Vérifier le quiz'
										: quiz.lineId
											? 'Ouvrir une salle'
											: 'Préparer la notation'}</Button
								>{/if}
						{:else}
							<Button size="sm" variant="outline" onclick={() => consult(quiz)}
								>Consulter<span class="sr-only"> {quiz.title}</span></Button
							>
							{#if quiz.roomId}<Button size="sm" href={resolve('/enseignant/quiz/[runId]', { runId: quiz.roomId })}
									>{quiz.roomStatus === 'closed' ? 'Voir les résultats' : 'Voir la salle'}</Button
								>{/if}
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{:else}
		<Empty.Root variant="surface"
			><Empty.Header
				><Empty.Media variant="icon"><Library /></Empty.Media><Empty.Title
					>{data.quizzes.length ? 'Aucun quiz pour ces filtres' : 'Votre bibliothèque est vide'}</Empty.Title
				><Empty.Description
					>{data.quizzes.length
						? 'Essayez un autre titre, une autre année ou les quiz archivés.'
						: data.courses.length
							? 'Créez un quiz pour l’un de vos cours. La date et le barème peuvent être choisis plus tard.'
							: 'Associez un cours à une classe de l’année en cours pour préparer un quiz.'}</Empty.Description
				></Empty.Header
			></Empty.Root
		>
	{/if}
</section>
<Dialog.Root bind:open={reading}>
	<Dialog.Content class="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>{selected?.title}</Dialog.Title>
			<Dialog.Description
				>{selected?.course} · {selected?.className} · {selected?.year} · Lecture seule</Dialog.Description
			>
		</Dialog.Header>
		{#if preview}
			{#await preview}
				<p role="status">Chargement des questions…</p>
			{:then quiz}
				<p class="text-muted-foreground">Durée de l’épreuve · {formatDurationSeconds(quiz.content.durationSeconds)}</p>
				<ol class="space-y-5">
					{#each quiz.content.questions as question, index (question.id)}
						<li class="min-w-0 space-y-3 border-t pt-4">
							<h3 class="font-medium wrap-anywhere whitespace-pre-wrap">
								<span class="text-muted-foreground">{index + 1}. </span><span>{question.prompt}</span>
							</h3>
							{#if question.code}<CodeBlock
									label={'Code de la question ' + (index + 1)}
									language={question.codeLanguage || undefined}>{question.code}</CodeBlock
								>{/if}
							<ul class="space-y-1">
								{#each question.options as option (option.id)}
									<li class="flex flex-wrap items-baseline gap-x-3">
										<span class="wrap-anywhere whitespace-pre-wrap">{option.text}</span>
										{#if question.correctOptionIds.includes(option.id)}<span
												class="text-xs font-medium text-muted-foreground">Bonne réponse</span
											>{/if}
									</li>
								{/each}
							</ul>
						</li>
					{/each}
				</ol>
			{:catch}
				<p role="alert">Les questions sont indisponibles.</p>
				{#if selected}<Button variant="outline" onclick={() => selected && consult(selected)}>Réessayer</Button>{/if}
			{/await}
		{/if}
		<Dialog.Footer><Button variant="outline" onclick={() => (reading = false)}>Fermer</Button></Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
<Dialog.Root bind:open={choosing}
	><Dialog.Content
		><Dialog.Header
			><Dialog.Title>{sourceId ? 'Dupliquer le quiz' : 'Créer un quiz'}</Dialog.Title><Dialog.Description
				>{sourceId
					? 'La copie reprend les questions et leurs réponses. Les dates, le barème, les salles et les résultats restent dans le cours d’origine.'
					: 'Choisissez le cours dans lequel préparer les questions.'}</Dialog.Description
			></Dialog.Header
		>
		<label class="grid gap-2 text-sm font-medium"
			>Cours de destination<NativeSelect.Root bind:value={destination} class="w-full"
				>{#each data.courses as item (item.contextId)}<NativeSelect.Option value={item.contextId}
						>{item.title} · {item.className}</NativeSelect.Option
					>{/each}</NativeSelect.Root
			></label
		>
		<Dialog.Footer
			><Button variant="outline" onclick={() => (choosing = false)}>Annuler</Button>{#if course}<Button
					href={workspace(course.moduleId, course.contextId, sourceId ? { dupliquer: sourceId } : { creer: '1' })}
					>Préparer les questions</Button
				>{/if}</Dialog.Footer
		>
	</Dialog.Content></Dialog.Root
>
