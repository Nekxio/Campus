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
	import Search from '@lucide/svelte/icons/search';
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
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
	const coursesWithQuizzes = $derived.by(() => {
		const groups: Record<string, typeof visible> = {};
		for (const quiz of visible) (groups[quiz.moduleId] ??= []).push(quiz);
		return Object.values(groups);
	});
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
<section class="quiz-catalogue">
	<header class="catalogue-mast">
		<div>
			<h1 class="page-title">Bibliothèque de quiz</h1>
			<p class="catalogue-count">{data.quizzes.length} quiz dans la bibliothèque</p>
		</div>
		<Button onclick={() => choose()} disabled={!data.courses.length}
			><Plus data-icon="inline-start" />Créer un quiz</Button
		>
	</header>
	<div class="catalogue-search">
		<Search aria-hidden="true" /><Input
			type="search"
			bind:value={query}
			aria-label="Rechercher"
			placeholder="Rechercher un titre, un cours, une classe…"
		/>
	</div>
	<Tabs.Root bind:value={archive}>
		<div class="catalogue-filters">
			<Tabs.List variant="line" aria-label="État des quiz">
				<Tabs.Trigger value="all">Tous</Tabs.Trigger><Tabs.Trigger value="active">Actifs</Tabs.Trigger><Tabs.Trigger
					value="archive">Archivés</Tabs.Trigger
				>
			</Tabs.List>
			<label class="catalogue-year"
				>Année<NativeSelect.Root bind:value={year}
					><NativeSelect.Option value="">Toutes</NativeSelect.Option>{#each years as item (item)}<NativeSelect.Option
							value={item}>{item}</NativeSelect.Option
						>{/each}</NativeSelect.Root
				></label
			>
		</div>
		<Tabs.Content value={archive} class="min-w-0"
			><div class="catalogue-index">
				{#if visible.length}
					{#each coursesWithQuizzes as courseQuizzes (courseQuizzes[0].moduleId)}
						<section class="catalogue-course">
							<header>
								<h2>{courseQuizzes[0].course}</h2>
								<span>{courseQuizzes.length} quiz</span>
							</header>
							<ul>
								{#each courseQuizzes as quiz (quiz.id)}
									{@const active = activeContexts.has(quiz.contextId)}
									<li id={'quiz-' + quiz.id} tabindex="-1" class="catalogue-row">
										<TeachingObject kind="quiz" />
										<div class="min-w-0">
											<h3 class="wrap-anywhere">{quiz.title}</h3>
											<p class="mt-1 text-sm text-muted-foreground">{quiz.className} · {quiz.year}</p>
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
										<div class="catalogue-actions">
											<Button
												variant="ghost"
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
												{#if quiz.roomId}<Button
														size="sm"
														href={resolve('/enseignant/quiz/[runId]', { runId: quiz.roomId })}
														>{quiz.roomStatus === 'closed' ? 'Voir les résultats' : 'Voir la salle'}</Button
													>
												{:else if !quiz.archived}<Button
														size="sm"
														href={(workspace(
															quiz.moduleId,
															quiz.contextId,
															quiz.needsReview
																? { quiz: quiz.id }
																: quiz.lineId
																	? { ouvrir: quiz.id }
																	: { notation: quiz.id }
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
												{#if quiz.roomId}<Button
														size="sm"
														href={resolve('/enseignant/quiz/[runId]', { runId: quiz.roomId })}
														>{quiz.roomStatus === 'closed' ? 'Voir les résultats' : 'Voir la salle'}</Button
													>{/if}
											{/if}
										</div>
									</li>
								{/each}
							</ul>
						</section>{/each}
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
			</div></Tabs.Content
		></Tabs.Root
	>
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

<style>
	.quiz-catalogue {
		max-width: 90rem;
		margin: auto;
		display: grid;
		grid-template-columns: minmax(0, 1.35fr) minmax(15rem, 0.65fr);
		align-items: end;
		gap: 1.55rem clamp(1.45rem, 4vw, 4rem);
	}
	.catalogue-mast {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
	}
	.catalogue-count,
	.catalogue-course header span {
		font-size: 0.875rem;
		color: var(--muted-foreground);
		font-variant-numeric: tabular-nums;
	}
	.catalogue-count {
		margin-top: 0.55rem;
	}
	.catalogue-search {
		position: relative;
		min-width: 0;
	}
	.catalogue-search :global(svg) {
		position: absolute;
		inset-block-start: 50%;
		inset-inline-start: 0.85rem;
		transform: translateY(-50%);
		width: 1.05rem;
		height: 1.05rem;
		color: var(--muted-foreground);
		pointer-events: none;
	}
	.catalogue-search :global(input) {
		padding-inline-start: 2.55rem;
		min-height: 2.9rem;
	}
	.quiz-catalogue :global([data-slot='tabs']) {
		grid-column: 1/-1;
		min-width: 0;
	}
	.catalogue-filters {
		display: flex;
		justify-content: space-between;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem 1rem;
		border-bottom: 1px solid var(--border);
	}
	.catalogue-filters :global([role='tablist']) {
		border: 0;
	}
	.catalogue-filters :global([role='tab']) {
		min-height: 2.75rem;
	}
	.catalogue-year {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.85rem;
		color: var(--muted-foreground);
		min-width: 0;
	}
	.catalogue-index {
		min-width: 0;
		display: grid;
		gap: 2.25rem;
		padding-top: 1rem;
	}
	.catalogue-course header {
		display: flex;
		align-items: baseline;
		gap: 0.65rem;
		margin-bottom: 0.75rem;
	}
	.catalogue-course h2 {
		font-size: clamp(1rem, 1.5vw, 1.34rem);
		font-weight: 620;
		letter-spacing: -0.018em;
		overflow-wrap: anywhere;
	}
	.catalogue-course ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 26rem), 1fr));
		gap: 0.75rem;
	}
	.catalogue-row {
		min-width: 0;
		display: grid;
		grid-template-columns: 4.25rem minmax(0, 1fr);
		align-items: start;
		gap: 0.8rem 1rem;
		padding: 1.05rem;
		border: 1px solid var(--border);
		background: var(--card);
		border-radius: var(--radius-container, 0.7rem);
		scroll-margin-top: 6rem;
	}
	.catalogue-row h3 {
		font-family: var(--font-display, var(--font-ui));
		font-size: 1.1rem;
		font-weight: 650;
		letter-spacing: -0.016em;
	}
	.catalogue-actions {
		grid-column: 1/-1;
		display: flex;
		justify-content: flex-end;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.35rem;
		padding-top: 0.7rem;
		border-top: 1px solid var(--border);
	}
	@media (max-width: 62rem) {
		.quiz-catalogue {
			grid-template-columns: 1fr;
			gap: 1rem;
		}
		.catalogue-search {
			width: min(100%, 32rem);
		}
	}
	@media (max-width: 35rem) {
		.catalogue-row {
			grid-template-columns: 3.25rem minmax(0, 1fr);
			padding: 0.8rem;
			gap: 0.65rem;
		}
		.catalogue-row :global(.teaching-object) {
			width: 3.25rem;
		}
		.catalogue-filters {
			align-items: flex-start;
		}
		.catalogue-actions {
			justify-content: flex-start;
		}
		.catalogue-year {
			padding-bottom: 0.35rem;
		}
	}
	@media (forced-colors: active) {
		.catalogue-row {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
