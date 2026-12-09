<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { tick, type Snippet } from 'svelte';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';

	let {
		open = $bindable(),
		query = $bindable(),
		title,
		description,
		inputLabel,
		placeholder,
		restoreFocus = true,
		onClose,
		children
	}: {
		open: boolean;
		query: string;
		title: string;
		description: string;
		inputLabel: string;
		placeholder: string;
		restoreFocus?: boolean;
		onClose?: () => void;
		children: Snippet;
	} = $props();

	let input = $state<HTMLInputElement | null>(null);
	let list = $state<HTMLDivElement | null>(null);
	let opener: HTMLElement | null = null;
	const onShortcut = (event: KeyboardEvent) => {
		if (
			event.repeat ||
			event.isComposing ||
			event.altKey ||
			!(event.metaKey || event.ctrlKey) ||
			event.key.toLowerCase() !== 'k'
		)
			return;
		if (!open && document.querySelector('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]'))
			return;
		event.preventDefault();
		if (!open && document.activeElement instanceof HTMLElement) opener = document.activeElement;
		open = !open;
	};
	afterNavigate(() => {
		open = false;
	});
	const openFocus = async (event: Event) => {
		event.preventDefault();
		if (!opener && document.activeElement instanceof HTMLElement) opener = document.activeElement;
		await tick();
		input?.focus();
	};
	const closeFocus = (event: Event) => {
		event.preventDefault();
		const target =
			opener?.isConnected && opener !== document.body
				? opener
				: Array.from(document.querySelectorAll<HTMLElement>('[data-command-trigger]')).find(
						(item) => item.getClientRects().length
					);
		if (restoreFocus) target?.focus({ preventScroll: true });
		opener = null;
		query = '';
		onClose?.();
	};
	const move = (event: KeyboardEvent) => {
		if (event.isComposing || !list) return;
		const links = Array.from(list.querySelectorAll<HTMLAnchorElement>('a[href]'));
		if (!links.length) return;
		const index = links.findIndex((link) => link === document.activeElement);
		if (event.key === 'Enter' && document.activeElement === input) {
			event.preventDefault();
			links[0].click();
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const next =
				index < 0 && event.key === 'ArrowUp'
					? links.length - 1
					: (index + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
			links[next].focus();
		}
	};
</script>

<svelte:window onkeydown={onShortcut} />
<Dialog.Root bind:open>
	<Dialog.Content
		class="command-dialog gap-2 p-4 sm:max-w-2xl sm:p-5"
		onOpenAutoFocus={openFocus}
		onCloseAutoFocus={closeFocus}
		onkeydown={move}
	>
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description class="sr-only">{description}</Dialog.Description>
		</Dialog.Header>
		<label class="command-input relative block">
			<span class="sr-only">{inputLabel}</span>
			<SearchIcon
				aria-hidden="true"
				class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				type="search"
				class="pl-10"
				maxlength={100}
				{placeholder}
				bind:ref={input}
				bind:value={query}
				autocomplete="off"
			/>
		</label>
		<div class="command-results" bind:this={list}>
			{@render children()}
		</div>
		<p class="command-help"><kbd>↑</kbd><kbd>↓</kbd> Parcourir <kbd>↵</kbd> Ouvrir <kbd>Échap</kbd> Fermer</p>
	</Dialog.Content>
</Dialog.Root>

<style>
	:global(.command-dialog) {
		max-height: min(41rem, 85dvh);
		grid-template-areas: 'heading close' 'search search' 'results results' 'help help';
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-rows: auto auto minmax(0, 1fr) auto;
	}
	:global(.command-dialog > [data-slot='dialog-header']) {
		grid-area: heading;
		align-self: center;
	}
	:global(.command-dialog > button) {
		grid-area: close;
		position: static;
		width: clamp(44px, 2.75rem, 60px);
		height: clamp(44px, 2.75rem, 60px);
		min-height: 44px;
	}
	.command-input {
		grid-area: search;
	}
	.command-results {
		grid-area: results;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-gutter: stable;
	}
	.command-results :global(h3) {
		margin: 0.85rem 0.55rem 0.25rem;
		font-size: 0.75rem;
		font-weight: 650;
		color: var(--muted-foreground);
	}
	.command-results :global(p) {
		padding: 0.5rem;
		color: var(--muted-foreground);
	}
	.command-results :global(li a) {
		display: flex;
		min-height: 2.85rem;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		padding: 0.4rem 0.55rem;
		border-radius: var(--radius-control);
	}
	.command-results :global(li a:is(:hover, :focus-visible)) {
		background: var(--accent);
		color: var(--accent-foreground);
		outline-offset: -2px;
	}
	.command-results :global(strong),
	.command-results :global(small) {
		display: block;
		overflow-wrap: anywhere;
	}
	.command-results :global(strong) {
		font-weight: 550;
	}
	.command-results :global(small) {
		color: var(--muted-foreground);
	}
	.command-results :global(svg) {
		width: 0.95rem;
		flex-shrink: 0;
		color: var(--muted-foreground);
	}
	.command-help {
		grid-area: help;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.3rem;
		padding-top: 0.55rem;
		border-top: 1px solid var(--border);
		font-size: 0.72rem;
		color: var(--muted-foreground);
	}
	.command-help kbd:not(:first-child) {
		margin-left: 0.35rem;
	}
	@media (pointer: coarse) {
		.command-help {
			display: none;
		}
	}
	@media (max-height: 34rem) {
		:global(.command-dialog) {
			max-height: calc(100dvh - 1rem);
			padding: clamp(12px, 1rem, 20px);
			row-gap: 0.3rem;
		}
		.command-results :global(h3) {
			margin-block: 0.3rem 0.1rem;
		}
		.command-help {
			display: none;
		}
	}

	.command-input :global(input) {
		min-height: 3rem;
		background: var(--card);
		border-radius: var(--radius-control);
		font-size: 1rem;
	}
	.command-results :global(li a strong) {
		font-family: var(--font-display);
		font-weight: 610;
	}
	.command-results :global(li a:focus-visible) {
		outline: 2px solid var(--ring);
	}
</style>
