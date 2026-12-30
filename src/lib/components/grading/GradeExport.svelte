<script lang="ts">
	import { browser } from '$app/env';
	import { onDestroy, onMount, tick } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import type { ResolvedPathname } from '$app/types';
	import { resolve } from '$app/paths';
	import RefreshIcon from '@lucide/svelte/icons/refresh-cw';
	import CheckIcon from '@lucide/svelte/icons/circle-check';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { IsMobile } from '#lib/hooks/is-mobile.svelte.js';
	import type { GradeGridData } from '#lib/domain/grading.js';
	import {
		blockingCorrectionQueue,
		gradeExportStatus,
		finalGradeExportResponse,
		gradeExportError
	} from '#lib/domain/grade-export.js';
	import { gradingSelectionQuery } from '#lib/domain/grading-selection.js';

	let {
		data,
		compact = false,
		blockersHref,
		viewingBlockers = false
	}: {
		data: GradeGridData;
		compact?: boolean;
		blockersHref?: ResolvedPathname;
		viewingBlockers?: boolean;
	} = $props();
	let expanded = $state(false);
	const mobile = new IsMobile();
	const status = $derived(gradeExportStatus(data));
	let pending = $state(false);
	let hydrated = $state(false);
	let disposed = false;
	onDestroy(() => {
		disposed = true;
	});
	onMount(() => {
		hydrated = true;
	});
	let refreshing = $state(false);
	let feedback = $state('');
	let failed = $state(false);
	let errorSummary = $state<HTMLDivElement | null>(null);
	const focusError = async () => {
		expanded = true;
		await tick();
		errorSummary?.focus({ preventScroll: true });
	};
	const focusPanelError = (event: Event) => {
		if (!errorSummary) return;
		event.preventDefault();
		errorSummary.focus({ preventScroll: true });
	};
	let feedbackContext = $state<string | null>(null);
	let staleContext = $state<string | null>(null);
	const needsRefresh = $derived(data.contextId !== null && staleContext === data.contextId);
	const ready = $derived(status.ready && !needsRefresh);
	const blockers = $derived(needsRefresh ? [] : blockingCorrectionQueue(data, status));
	const blockingCorrection = $derived(blockers.find((item) => !item.retake) ?? blockers[0]);
	const affectedStudents = $derived(new Set(blockers.map((item) => item.studentId)).size);
	const currentFeedback = $derived(feedbackContext === data.contextId ? feedback : '');
	const download = async () => {
		if (!browser) return;
		if (pending || !ready || !data.contextId) return;
		const contextId = data.contextId;
		pending = true;
		feedback = '';
		feedbackContext = contextId;
		failed = false;
		let problem = 'Impossible de préparer le PDF. Réessayez.';
		try {
			const response = await fetch(resolve('/api/teaching/contexts/[contextId]/export', { contextId }), {
				cache: 'no-store'
			});
			const payload = await response.json();
			if (disposed || data.contextId !== contextId) return;
			if (!response.ok) {
				if (response.status === 409 || response.status === 404) staleContext = contextId;
				const parsed = gradeExportError.safeParse(payload);
				problem = parsed.success ? parsed.data.message : 'Export indisponible. Réessayez.';
				throw new Error(problem);
			}
			const { document } = finalGradeExportResponse.parse(payload);
			if (disposed || data.contextId !== contextId) return;
			const { downloadGradePdf } = await import('#lib/client/grade-pdf.js');
			if (disposed || data.contextId !== contextId) return;
			await downloadGradePdf(document);
			feedback =
				document.students.length === 1
					? `PDF préparé pour l’étudiant de ${document.className}.`
					: `PDF préparé pour les ${document.students.length} étudiants de ${document.className}.`;
		} catch {
			if (disposed || data.contextId !== contextId) return;
			failed = true;
			feedback = problem;
			await focusError();
		} finally {
			pending = false;
		}
	};
	const refresh = async () => {
		if (refreshing) return;
		refreshing = true;
		const contextId = data.contextId;
		feedbackContext = contextId;
		if (!failed) feedback = '';
		try {
			await invalidateAll();
			if (disposed || data.contextId !== contextId) return;
			staleContext = null;
			failed = false;
			feedback = 'Résultats actualisés.';
		} catch {
			if (disposed || data.contextId !== contextId) return;
			failed = true;
			feedback = 'Impossible d’actualiser la grille. Réessayez.';
			await focusError();
		} finally {
			refreshing = false;
		}
	};
</script>

{#snippet exportFeedback()}
	<p role="status" class="text-sm wrap-anywhere text-muted-foreground empty:hidden">{!failed ? currentFeedback : ''}</p>
{/snippet}

{#snippet downloadButton()}
	<Button
		type="button"
		variant={compact ? 'outline' : 'default'}
		class="export-download min-h-11"
		disabled={!hydrated || !ready || pending || refreshing}
		onclick={download}
		aria-describedby="pdf-scope"
	>
		{#if pending}<Spinner data-icon="inline-start" />{:else}<DownloadIcon data-icon="inline-start" />{/if}
		{pending ? 'Préparation du PDF…' : 'Télécharger le PDF'}
	</Button>
{/snippet}

{#snippet correctionLink()}
	{#if blockingCorrection && data.contextId}
		<Button
			variant="outline"
			class="min-h-11 max-w-full text-wrap wrap-anywhere"
			href={resolve('/enseignant/notation/[contextId]/[studentId]', {
				contextId: data.contextId,
				studentId: blockingCorrection.studentId
			}) + `?${gradingSelectionQuery({ assessmentId: blockingCorrection.assessmentId })}&file=blocages`}
			>Ouvrir la correction de {blockingCorrection.name}</Button
		>
	{/if}
{/snippet}

{#snippet exportDescription()}
	{needsRefresh
		? 'Les résultats ont changé. Actualisez la grille avant l’export.'
		: ready
			? 'Toute la classe, même avec une recherche ou un filtre.'
			: status.reason}
{/snippet}

{#snippet exportFailure()}
	{#if currentFeedback && failed}
		<Alert.Root variant="destructive" bind:ref={errorSummary} tabindex={-1}>
			<CircleAlertIcon aria-hidden="true" />
			<Alert.Title>PDF indisponible</Alert.Title>
			<Alert.Description>
				<p class="wrap-anywhere">{currentFeedback}</p>
				<Button type="button" variant="outline" class="mt-3 min-h-11" disabled={refreshing || pending} onclick={refresh}
					>{refreshing ? 'Actualisation…' : 'Actualiser la grille'}</Button
				>
			</Alert.Description>
		</Alert.Root>
	{/if}
{/snippet}

{#snippet exportStatus()}
	<DownloadIcon data-icon="inline-start" aria-hidden="true" />
	<span class="min-w-0 flex-1 wrap-anywhere"
		>PDF de la classe · {status.complete}/{status.total} étudiant{status.total > 1 ? 's' : ''}</span
	>
	<span class="text-xs text-muted-foreground"
		>{needsRefresh ? 'À actualiser' : ready ? 'Disponible' : 'Indisponible'}</span
	>
	<ChevronRightIcon data-icon="inline-end" aria-hidden="true" />
{/snippet}

<div class="grade-export flex min-w-0 flex-col gap-3" data-compact={compact}>
	{#if compact}
		<section aria-label="Export PDF du module" class="flex min-w-0 flex-wrap items-center gap-3">
			{#if !hydrated}
				<details class="min-w-0 flex-1 basis-64">
					<summary
						class="flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 text-sm font-medium [&_svg]:size-4 [&_svg]:shrink-0"
					>
						{@render exportStatus()}
					</summary>
					<div class="flex min-w-0 flex-col items-start gap-3 px-3 pb-3">
						<p class="text-sm wrap-anywhere text-muted-foreground">{@render exportDescription()}</p>
						{@render correctionLink()}
					</div>
				</details>
			{:else}
				<Sheet.Root bind:open={expanded}>
					<Sheet.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="ghost"
								class="h-auto min-h-11 min-w-0 flex-1 basis-64 justify-start text-start whitespace-normal"
							>
								{@render exportStatus()}
							</Button>
						{/snippet}
					</Sheet.Trigger>
					<Sheet.Content
						side={mobile.current ? 'bottom' : 'right'}
						class="min-h-0 gap-0 overflow-hidden data-[side=bottom]:max-h-[85dvh] data-[side=right]:h-dvh data-[side=right]:sm:max-w-md"
						onOpenAutoFocus={focusPanelError}
					>
						<Sheet.Header class="shrink-0 pr-16">
							<Sheet.Title>PDF de la classe</Sheet.Title>
							<Sheet.Description
								>{status.complete}/{status.total} étudiant{status.total > 1 ? 's' : ''} avec des résultats complets</Sheet.Description
							>
						</Sheet.Header>
						<div class="flex min-h-0 min-w-0 flex-col items-start gap-4 overflow-y-auto overscroll-contain px-6 pb-6">
							<p class="text-sm wrap-anywhere text-muted-foreground" aria-live="polite">
								{@render exportDescription()}
							</p>
							{@render correctionLink()}
							{@render exportFailure()}
							{@render downloadButton()}
							{@render exportFeedback()}
						</div>
					</Sheet.Content>
				</Sheet.Root>
			{/if}
			{#if status.ready}
				{@render downloadButton()}
			{:else if blockersHref && blockingCorrection}
				<Button
					variant="outline"
					class="min-h-11 wrap-anywhere"
					href={blockersHref}
					aria-current={viewingBlockers ? 'page' : undefined}
				>
					{blockers.length} correction{blockers.length > 1 ? 's' : ''} pour
					{affectedStudents} étudiant{affectedStudents > 1 ? 's' : ''}
				</Button>
			{/if}
			<Button
				type="button"
				class="min-w-11"
				variant="ghost"
				disabled={!hydrated || pending || refreshing}
				aria-label={refreshing ? 'Actualisation…' : 'Actualiser'}
				title="Actualiser les résultats"
				onclick={refresh}
				>{#if refreshing}<Spinner aria-hidden="true" />{:else}<RefreshIcon aria-hidden="true" />{/if}<span
					class="refresh-label">{refreshing ? 'Actualisation…' : 'Actualiser'}</span
				></Button
			>
			<p id="pdf-scope" class="sr-only">
				Grille complète de la classe, sans détail des critères ni commentaires privés.
			</p>
		</section>
	{:else}
		<Alert.Root role="region" aria-label="Export PDF du module" class="flex flex-wrap items-center gap-4">
			{#if ready}<CheckIcon aria-hidden="true" />{:else}<ClockIcon aria-hidden="true" />{/if}
			<div class="min-w-0 flex-1" aria-live="polite">
				<Alert.Title
					>{needsRefresh
						? 'Résultats à actualiser'
						: status.total
							? `${status.complete}/${status.total} étudiants · ${ready ? 'résultats requis définitifs' : 'export en attente'}`
							: 'Export du module'}</Alert.Title
				>
				<Alert.Description>{@render exportDescription()}</Alert.Description>
			</div>
			{@render correctionLink()}
			{@render downloadButton()}
			<p id="pdf-scope" class="sr-only">
				Grille complète de la classe, sans détail des critères ni commentaires privés.
			</p>
		</Alert.Root>
		{@render exportFailure()}
	{/if}
	{#if !expanded}{@render exportFeedback()}{/if}
</div>

<style>
	@container workspace (width < 44rem) {
		.refresh-label {
			display: none;
		}
	}
	@media (max-width: 39.99rem) {
		.grade-export:not([data-compact='true']) :global(.export-download) {
			width: 100%;
		}
	}
</style>
