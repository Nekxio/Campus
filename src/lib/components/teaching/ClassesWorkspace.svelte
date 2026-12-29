<script lang="ts">
	import { notify } from '#lib/client/notifications.js';
	import { goto, refreshAll } from '$app/navigation';
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { gradingSelectionQuery } from '#lib/domain/grading-selection.js';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import BookIcon from '@lucide/svelte/icons/book-open';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import UsersIcon from '@lucide/svelte/icons/users';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import TeachingObject from '#lib/components/shared/TeachingObject.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { ClassesData, ClassSummary } from '#lib/teaching/types.js';
	import ClassRoster from './ClassRoster.svelte';
	import ClassDetailsDialog from './ClassDetailsDialog.svelte';
	import ClassModuleDialog from './ClassModuleDialog.svelte';
	import WorkSurface from '#lib/components/shared/WorkSurface.svelte';

	let { data }: { data: ClassesData } = $props();
	const selected = $derived(data.selected);
	let selectedId = $derived(data.selected?.id ?? '');
	let details = $state.raw<{ record: ClassSummary | null; opener: HTMLElement } | null>(null);
	let attachOpener = $state.raw<HTMLElement | null>(null);
	let switching = $state(false);
	let refreshError = $state('');
	let refreshing = $state(false);
	let feedback = $state<HTMLDivElement | null>(null);

	async function closeDialog() {
		const opener = details?.opener ?? attachOpener;
		details = null;
		attachOpener = null;
		await tick();
		// Confirming a discard unmounts both dialogs in the same update.
		if (document.activeElement === document.body && opener?.isConnected) opener.focus({ preventScroll: true });
	}

	async function focusFeedback() {
		await tick();
		feedback?.focus();
	}

	const chooseClass = async (value: string) => {
		if (!value || switching) return;
		switching = true;
		refreshError = '';
		try {
			await goto(resolve(`/enseignant/classes?classe=${encodeURIComponent(value)}`));
		} catch {
			selectedId = data.selected?.id ?? '';
			refreshError = 'Cette classe ne peut pas être chargée. Réessayez.';
			await focusFeedback();
		} finally {
			switching = false;
		}
	};

	async function saved(text: string, classId?: string) {
		notify(text);
		refreshError = '';
		refreshing = true;
		try {
			if (classId) await goto(resolve(`/enseignant/classes?classe=${encodeURIComponent(classId)}`));
			await refreshAll();
		} catch {
			refreshError =
				'La modification est enregistrée, mais la liste n’a pas pu être actualisée. Rechargez-la avant de continuer.';
			await focusFeedback();
		} finally {
			refreshing = false;
		}
	}

	async function rosterSaved(text: string) {
		await saved(text);
		return !refreshError;
	}

	async function retryRefresh() {
		if (refreshing) return;
		refreshing = true;
		try {
			await refreshAll();
			refreshError = '';
			notify('Liste actualisée.', 'info');
		} catch {
			refreshError = 'La liste ne peut pas être actualisée. Réessayez.';
			await focusFeedback();
		} finally {
			refreshing = false;
		}
	}
</script>

<div class="classes-workspace min-w-0" aria-busy={switching}>
	<div class="classes-heading flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="page-title">Mes classes</h1>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if data.classes.length}
				<Button
					class="min-h-11"
					disabled={switching || refreshing}
					onclick={(event) => (details = { record: null, opener: event.currentTarget })}
				>
					<PlusIcon data-icon="inline-start" aria-hidden="true" />Nouvelle classe
				</Button>
			{/if}
			<Button href={resolve('/enseignant/classes/annees')} variant="outline" class="min-h-11">Fin d’année</Button>
		</div>
	</div>
	<div class="class-directory-layout">
		{#if data.classes.length > 1 || (data.classes.length && !selected)}
			<nav class="class-directory" aria-label="Classes" inert={switching || refreshing}>
				<ul>
					{#each data.classes as record (record.id)}
						<li>
							<a
								href={resolve(`/enseignant/classes?classe=${encodeURIComponent(record.id)}`)}
								aria-label={record.name}
								aria-describedby={`class-meta-${record.id}`}
								aria-current={selected?.id === record.id ? 'page' : undefined}
								onclick={(event) => {
									if (
										event.defaultPrevented ||
										event.button !== 0 ||
										event.metaKey ||
										event.ctrlKey ||
										event.shiftKey ||
										event.altKey
									)
										return;
									event.preventDefault();
									void chooseClass(record.id);
								}}
								><TeachingObject kind="class" size="small" />
								<div>
									<span>{record.name}</span><small id={`class-meta-${record.id}`}
										>{record.academicYear} · {record.studentCount} étudiant{record.studentCount > 1 ? 's' : ''}</small
									>
								</div></a
							>
						</li>
					{/each}
				</ul>
			</nav>
		{/if}
		<div class="class-detail">
			{#if data.classes.length > 1 || (data.classes.length && !selected)}
				<Field.FieldGroup class="class-scope">
					<Field.Field data-disabled={switching || refreshing}>
						<Field.FieldLabel for="selected-class">Classe</Field.FieldLabel>
						<NativeSelect.Root
							id="selected-class"
							bind:value={selectedId}
							class="w-full"
							disabled={switching || refreshing}
							onchange={(event) => chooseClass(event.currentTarget.value)}
						>
							{#if !selected}<NativeSelect.Option value="" disabled>Choisir une classe</NativeSelect.Option>{/if}
							{#each data.classes as record (record.id)}<NativeSelect.Option value={record.id}
									>{record.name}</NativeSelect.Option
								>{/each}
						</NativeSelect.Root>
					</Field.Field>
				</Field.FieldGroup>
			{/if}
			<p role="status" aria-live="polite" class="mt-3 text-sm text-muted-foreground empty:mt-0">
				{switching ? 'Chargement de la classe…' : ''}
			</p>
			{#if refreshError}
				<Alert.Root class="mt-3" role="alert" bind:ref={feedback} tabindex={-1}>
					<Alert.Title>Actualisation nécessaire</Alert.Title>
					<Alert.Description
						><p>{refreshError}</p>
						<Button variant="outline" class="mt-2 min-h-11" disabled={refreshing} onclick={retryRefresh}
							>{refreshing ? 'Actualisation…' : 'Actualiser la liste'}</Button
						></Alert.Description
					>
				</Alert.Root>
			{/if}
			{#if selected}
				<div class="class-context mt-6 flex flex-wrap items-center justify-between gap-3">
					<div class="flex max-w-full min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
						<h2 class="max-w-full section-title">
							{selected.name}
						</h2>
						<p class="text-sm text-muted-foreground">Année {selected.academicYear}</p>
					</div>
					<Button
						variant="outline"
						class="min-h-11"
						disabled={switching || refreshing}
						onclick={(event) => (details = { record: selected, opener: event.currentTarget })}
					>
						<PencilIcon data-icon="inline-start" aria-hidden="true" />Modifier la classe
					</Button>
				</div>
				<nav aria-label="Sections de la classe" class="class-sections">
					<Button variant="outline" href="#class-roster">Étudiants</Button><Button
						variant="outline"
						href="#class-modules-title">Cours associés</Button
					>
				</nav>
				<div class="class-body" inert={switching || refreshing} aria-busy={refreshing}>
					<WorkSurface id="class-roster" tabindex={-1} aria-label="Étudiants de la classe" class="scroll-mt-6">
						<ClassRoster record={selected} onSaved={rosterSaved} onReload={refreshAll} />
					</WorkSurface>
					<section aria-labelledby="class-modules-title" class="modules-panel min-w-0">
						<div class="mb-2 flex items-center gap-3">
							<h3 id="class-modules-title" tabindex="-1" class="panel-title">Cours associés</h3>
							<span class="text-sm text-muted-foreground tabular-nums">{selected.modules.length}</span>
						</div>

						{#if selected.modules.length}
							<ul class="mt-3 divide-y">
								{#each selected.modules as module (module.id)}
									{@const grading = gradingSelectionQuery({
										academicYear: selected.academicYear,
										classId: selected.id,
										moduleId: module.id
									})}
									<li class="flex flex-wrap items-center gap-x-2">
										<a
											href={resolve(`/enseignant/modules/[moduleId]?classe=${selected.id}&section=planning`, {
												moduleId: module.id
											})}
											class="flex min-w-0 flex-1 basis-40 items-center gap-3 rounded-sm text-sm outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/30"
										>
											<BookIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
											<div class="min-w-0 flex-1">
												<span class="block font-medium break-words">{module.title}</span>
											</div>
											<ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
										</a>
										<Button
											variant="link"
											href={resolve(`/enseignant/notation?${grading}`)}
											aria-label={`Notation · ${module.title}`}>Notation</Button
										>
									</li>
								{/each}
							</ul>
						{:else}
							<Empty.Root class="mt-6"
								><Empty.Header
									><Empty.Title>Aucun cours associé</Empty.Title><Empty.Description
										>Rattachez un cours pour préparer les séances de cette classe.</Empty.Description
									></Empty.Header
								></Empty.Root
							>
						{/if}
						<Button
							variant="outline"
							class="mt-(--space-content) min-h-11 w-full"
							onclick={(event) => (attachOpener = event.currentTarget)}
						>
							<PlusIcon data-icon="inline-start" aria-hidden="true" />Rattacher un cours
						</Button>
					</section>
				</div>
			{:else}
				<Empty.Root
					variant={data.classes.length ? 'plain' : 'surface'}
					class={data.classes.length ? 'mt-6' : undefined}
				>
					<Empty.Header
						><Empty.Media variant="icon"><UsersIcon aria-hidden="true" /></Empty.Media><Empty.Title
							>{data.classes.length ? 'Choisissez une classe' : 'Votre première classe'}</Empty.Title
						><Empty.Description
							>{data.classes.length
								? 'Utilisez le sélecteur pour retrouver les étudiants et cours de l’année.'
								: 'Créez une classe annuelle pour regrouper ses étudiants et ses cours.'}</Empty.Description
						></Empty.Header
					>
					{#if !data.classes.length}<Empty.Content
							><Button class="min-h-11" onclick={(event) => (details = { record: null, opener: event.currentTarget })}
								>Créer une classe</Button
							></Empty.Content
						>{/if}
				</Empty.Root>
			{/if}
		</div>
	</div>
</div>

{#if details}<ClassDetailsDialog
		record={details.record}
		onClose={closeDialog}
		onSaved={saved}
		onReload={refreshAll}
	/>{/if}
{#if attachOpener && selected}<ClassModuleDialog
		record={selected}
		modules={data.modules}
		onClose={closeDialog}
		onSaved={saved}
		onReload={refreshAll}
	/>{/if}

<style>
	.class-directory-layout {
		display: grid;
		min-width: 0;
		gap: 1.25rem;
		margin-top: 1.25rem;
	}
	.class-directory {
		display: none;
	}
	.class-detail {
		min-width: 0;
	}
	.class-context {
		padding-top: 0.125rem;
	}
	.class-context h2 {
		font: 620 1.6rem/1.18 var(--font-display);
		letter-spacing: -0.032em;
	}
	.class-body {
		display: grid;
		gap: 1.4rem;
		margin-top: 1.15rem;
		align-items: start;
	}
	.class-body :global(#class-roster),
	.modules-panel {
		padding: 1.25rem 0 0;
		border: 0;
		border-top: 1px solid var(--workspace-divider);
		border-radius: 0;
		background: transparent;
	}
	.modules-panel :global(ul a) {
		min-height: 3.5rem;
		padding: 0.65rem 0.15rem;
	}
	.class-sections {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		margin-top: 0.85rem;
	}
	.classes-workspace :global([data-slot='native-select']) {
		min-height: 44px;
	}
	@media (min-width: 64rem) {
		.class-directory {
			display: block;
		}
		.class-directory ul {
			display: flex;
			flex-wrap: wrap;
			gap: 0.45rem;
			align-items: center;
			padding-bottom: 0;
		}
		.class-directory a {
			display: flex;
			align-items: center;
			gap: 0.65rem;
			min-height: 44px;
			min-width: 0;
			overflow-wrap: anywhere;
			border: 1px solid var(--border);
			border-radius: var(--radius-control);
			padding: 0.4rem 0.8rem;
			font-weight: 550;
			font-size: 0.88rem;
			background: var(--card);
		}
		.class-directory li {
			min-width: 0;
		}
		.class-directory a div {
			display: grid;
		}
		.class-directory a small {
			font-weight: 450;
			font-size: 0.74rem;
			color: var(--muted-foreground);
		}
		.class-directory a[aria-current] {
			background: var(--accent);
			border-color: var(--primary);
			color: var(--accent-foreground);
		}
		.class-directory a:hover {
			border-color: var(--control-border);
		}
		.class-directory a :global(svg) {
			width: 1rem;
		}
		.classes-workspace :global(.class-scope) {
			display: none;
		}
		.class-context {
			margin-top: 0;
		}
		.class-body {
			grid-template-columns: minmax(0, 1.5fr) minmax(13rem, 0.85fr);
			gap: clamp(1.3rem, 3vw, 3rem);
		}
		.class-sections {
			display: none;
		}
	}
	@media (min-width: 88rem) {
		.class-directory-layout:has(.class-directory) {
			grid-template-columns: clamp(13rem, 16vw, 18rem) minmax(0, 1fr);
			gap: 1.75rem;
		}
		.class-directory ul {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
		}
		.class-body {
			grid-template-columns: minmax(0, 1.8fr) minmax(14rem, 1fr);
			gap: 1.5rem;
		}
	}
	@media (max-width: 39.99rem) {
		.classes-heading > div:last-child {
			width: 100%;
		}
		.classes-heading > div:last-child :global(button),
		.classes-heading > div:last-child :global(a) {
			flex: 1;
		}
	}
	@media (pointer: coarse) {
		.classes-workspace :global(select) {
			font-size: 1rem;
		}
	}
</style>
