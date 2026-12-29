<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import SunIcon from '@lucide/svelte/icons/sun';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import { mode, resetMode, setMode, setTheme, theme, userPrefersMode } from 'mode-watcher';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { cn } from '#lib/utils.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';

	const themes = [
		{ value: 'light', label: 'Clair', accessibleLabel: 'Thème clair', icon: SunIcon },
		{ value: 'dark', label: 'Sombre', accessibleLabel: 'Thème sombre', icon: MoonIcon },
		{ value: 'system', label: 'Système', accessibleLabel: 'Thème système', icon: MonitorIcon }
	] as const;
	const accents = [
		{ value: 'coral', label: 'Indigo' },
		{ value: 'blue', label: 'Azur' },
		{ value: 'sage', label: 'Fuchsia' },
		{ value: 'violet', label: 'Violet' }
	] as const;
	const selectedAccent = $derived(accents.find((accent) => accent.value === theme.current) ?? accents[0]);

	const changeTheme = (value: string) => {
		if (value === 'system') resetMode();
		else if (value === 'light' || value === 'dark') setMode(value);
	};

	const moveBetweenAccents = (event: KeyboardEvent & { currentTarget: HTMLElement }) => {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		const item = event.currentTarget;
		const next =
			event.key === 'ArrowRight'
				? (item.nextElementSibling ?? item.parentElement?.firstElementChild)
				: (item.previousElementSibling ?? item.parentElement?.lastElementChild);
		if (next instanceof HTMLElement) {
			event.preventDefault();
			next.focus();
		}
	};
</script>

<div class="theme-switcher shrink-0">
	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			class={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }))}
			aria-label="Choisir le thème"
			title={`Thème : ${themes.find((theme) => theme.value === userPrefersMode.current)?.label ?? 'Système'}`}
		>
			{#if mode.current === 'dark'}<MoonIcon aria-hidden="true" />{:else}<SunIcon aria-hidden="true" />{/if}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content side="bottom" align="end" class="w-52">
			<DropdownMenu.RadioGroup
				aria-label="Thème de l’interface"
				bind:value={() => userPrefersMode.current, changeTheme}
			>
				{#each themes as theme (theme.value)}
					<DropdownMenu.RadioItem
						value={theme.value}
						aria-label={theme.accessibleLabel}
						class="min-h-11 gap-2 pl-2"
						closeOnSelect
					>
						<theme.icon aria-hidden="true" />{theme.label}
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
			<DropdownMenu.Separator />
			<DropdownMenu.Label aria-hidden="true" class="flex flex-wrap items-center justify-between gap-2 py-2">
				Couleur d’accent <span class="text-popover-foreground">{selectedAccent.label}</span>
			</DropdownMenu.Label>
			<DropdownMenu.RadioGroup
				class="grid grid-cols-4"
				aria-label="Couleur d’accent"
				bind:value={() => selectedAccent.value, setTheme}
			>
				{#each accents as accent (accent.value)}
					<DropdownMenu.RadioItem
						value={accent.value}
						aria-label={accent.label}
						title={accent.label}
						textValue={accent.label}
						class="min-h-11 min-w-[44px] justify-center p-0 [&>[data-slot=dropdown-menu-radio-item-indicator]]:hidden"
						onkeydown={moveBetweenAccents}
						closeOnSelect
					>
						{#snippet children({ checked })}
							<span
								class="grid size-6 shrink-0 place-items-center rounded-full"
								style:background-color={`var(--accent-${accent.value}-swatch)`}
								aria-hidden="true"
							>
								{#if checked}<CheckIcon class="text-primary-foreground!" />{/if}
							</span>
						{/snippet}
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</div>

<style>
	@media (pointer: coarse) {
		.theme-switcher :global([data-slot='dropdown-menu-trigger']) {
			min-width: 2.75rem;
			min-height: 2.75rem;
		}
	}
</style>
