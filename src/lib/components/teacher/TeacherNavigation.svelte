<script lang="ts">
	import BrandMark from '#lib/components/shared/BrandMark.svelte';
	import MoreIcon from '@lucide/svelte/icons/chevrons-up-down';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import ActionNotice from '#lib/components/ActionNotice.svelte';
	import { notifyAfterNavigation } from '#lib/client/notifications.js';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import HomeIcon from '@lucide/svelte/icons/house';
	import BookIcon from '@lucide/svelte/icons/book-open';
	import UsersIcon from '@lucide/svelte/icons/users';
	import QuizIcon from '@lucide/svelte/icons/list-checks';

	import PenIcon from '@lucide/svelte/icons/clipboard-pen';

	import UserIcon from '@lucide/svelte/icons/user-round';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { authClient } from '#lib/auth-client.js';
	import { getInitials } from '#lib/profile.js';
	import * as Alert from '#lib/components/ui/alert/index.js';

	let {
		userName,
		active = 'home'
	}: {
		userName: string;
		active?: 'home' | 'classes' | 'modules' | 'quiz' | 'grading' | 'student-view' | 'applications' | 'account';
	} = $props();
	const sidebar = Sidebar.useSidebar();
	const railButtonLayout =
		'group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0!';
	const destinationsList = [
		{ key: 'home', label: 'Accueil', href: '/', icon: HomeIcon },
		{ key: 'modules', label: 'Mes cours', href: '/enseignant/modules', icon: BookIcon },
		{ key: 'classes', label: 'Classes', href: '/enseignant/classes', icon: UsersIcon },
		{ key: 'quiz', label: 'Quiz', href: '/enseignant/quiz', icon: QuizIcon },
		{ key: 'grading', label: 'Notation', href: '/enseignant/notation', icon: PenIcon },
		{ key: 'student-view', label: 'Liens étudiants', href: '/enseignant/vue-etudiante', icon: GlobeIcon }
	] as const;
	const navigationGroups = [
		{ name: 'Enseignement', items: destinationsList.slice(0, 3) },
		{ name: 'Évaluation', items: destinationsList.slice(3, 5) },
		{ name: 'Publication', items: destinationsList.slice(5) }
	];
	const initials = $derived(getInitials(userName));
	let signingOut = $state(false);
	let signOutFailed = $state(false);
	let userMenuOpen = $state(false);
	let signOutSummary = $state<HTMLDivElement | null>(null);
	const navigationVisible = $derived(!sidebar.isMobile || sidebar.openMobile);
	const inlineSignOutVisible = $derived(navigationVisible && !userMenuOpen);

	$effect(() => {
		// Reset the portaled menu when navigation hides; a derived open value would reopen it later.
		if (!navigationVisible) userMenuOpen = false;
		if (!sidebar.isMobile && sidebar.openMobile) {
			userMenuOpen = false;
			sidebar.setOpenMobile(false);
			document.getElementById('sidebar-toggle')?.focus({ preventScroll: true });
		}
	});

	async function signOut(event: Event) {
		event.preventDefault();
		if (signingOut) return;
		userMenuOpen = false;
		signingOut = true;
		signOutFailed = false;
		try {
			const result = await authClient.signOut();
			if (result.error || result.data?.success !== true) throw new Error('Sign out failed.');
			notifyAfterNavigation('signed-out');
			window.location.assign('/connexion');
		} catch {
			signOutFailed = true;
			signingOut = false;
			await tick();
			if (inlineSignOutVisible) signOutSummary?.focus();
		}
	}

	function closeNavigation() {
		userMenuOpen = false;
		sidebar.setOpenMobile(false);
	}

	function restoreMenuFocus(event: Event) {
		if (!navigationVisible) {
			event.preventDefault();
			document.getElementById('sidebar-toggle')?.focus();
		}
	}
</script>

<ActionNotice
	message={signOutFailed && !inlineSignOutVisible ? 'La déconnexion n’a pas pu être confirmée. Réessayez.' : ''}
	kind="error"
	duration={Infinity}
	dismissOnClear
/>

{#snippet identity()}
	<Avatar.Root aria-hidden="true">
		<Avatar.Fallback style="--muted-foreground: var(--foreground)">{initials}</Avatar.Fallback>
	</Avatar.Root>
	<div class="grid min-w-0 flex-1 text-start leading-tight">
		<span class="text-sm font-medium wrap-anywhere whitespace-normal text-foreground">{userName}</span>
		<span
			class="text-xs wrap-anywhere whitespace-normal text-muted-foreground"
			style="--muted-foreground: var(--foreground)">Espace enseignant</span
		>
	</div>
{/snippet}

<Sidebar.Root variant="sidebar" collapsible="icon" class="campus-sidebar">
	<Sidebar.Header class="justify-center px-4 py-0 group-data-[collapsible=icon]:px-0">
		<nav aria-label="Accueil de Campus">
			<a href={resolve('/')} onclick={closeNavigation} class="brand-home" aria-label="Campus" title="Campus"
				><BrandMark /><span class="nav-label">Campus</span></a
			>
		</nav>
	</Sidebar.Header>
	<Sidebar.Content
		class="group-data-[collapsible=icon]:overflow-x-hidden group-data-[collapsible=icon]:overflow-y-auto"
	>
		<nav aria-label="Navigation principale" class="pt-3">
			{#each navigationGroups as group (group.name)}
				<Sidebar.Group role="group" aria-label={`Navigation · ${group.name}`} class="group-data-[collapsible=icon]:px-0"
					><p class="sidebar-caption">{group.name}</p>
					<Sidebar.Menu>
						{#each group.items as item (item.href)}
							{@const selected = active === item.key}
							<Sidebar.MenuItem
								><Sidebar.MenuButton isActive={selected} tooltipContent={item.label} class={railButtonLayout}>
									{#snippet child({ props })}<a
											{...props}
											href={resolve(item.href)}
											aria-label={item.label}
											aria-current={selected ? 'page' : undefined}
											onclick={closeNavigation}
										>
											<item.icon aria-hidden="true" /><span class="nav-label">{item.label}</span>
										</a>{/snippet}
								</Sidebar.MenuButton></Sidebar.MenuItem
							>
						{/each}
					</Sidebar.Menu>
				</Sidebar.Group>
			{/each}
		</nav>
	</Sidebar.Content>
	<Sidebar.Footer class="px-2 py-3 group-data-[collapsible=icon]:px-0">
		<Sidebar.Menu
			><Sidebar.MenuItem>
				<DropdownMenu.Root bind:open={userMenuOpen}>
					<DropdownMenu.Trigger
						>{#snippet child({ props })}<Sidebar.MenuButton
								{...props}
								size="lg"
								tooltipContent={userName}
								class={railButtonLayout}
								aria-label={`Menu utilisateur de ${userName}`}
							>
								<span class="identity-initials" aria-hidden="true">{initials}</span><span class="identity-label"
									><b>{userName}</b><small>Espace enseignant</small></span
								><MoreIcon class="account-more ml-auto size-4" aria-hidden="true" /></Sidebar.MenuButton
							>{/snippet}</DropdownMenu.Trigger
					>
					<DropdownMenu.Content
						id="sidebar-account-menu"
						class="w-56"
						side={sidebar.isMobile ? 'top' : 'right'}
						align="end"
						sideOffset={4}
						onCloseAutoFocus={restoreMenuFocus}
					>
						<DropdownMenu.Group>
							<DropdownMenu.Label class="p-0">
								<div class="flex items-center gap-2 px-2 py-3">{@render identity()}</div>
							</DropdownMenu.Label>
						</DropdownMenu.Group>
						<DropdownMenu.Separator />
						<DropdownMenu.Group>
							<DropdownMenu.Item class="gap-2 px-2">
								{#snippet child({ props })}
									<a
										{...props}
										href={resolve('/enseignant/compte')}
										aria-current={active === 'account' ? 'page' : undefined}
										onclick={closeNavigation}><UserIcon aria-hidden="true" />Compte</a
									>
								{/snippet}
							</DropdownMenu.Item>
							<DropdownMenu.Item class="gap-2 px-2">
								{#snippet child({ props })}
									<a
										{...props}
										href={resolve('/enseignant/applications')}
										aria-current={active === 'applications' ? 'page' : undefined}
										onclick={closeNavigation}><PlugIcon aria-hidden="true" />Applications connectées</a
									>
								{/snippet}
							</DropdownMenu.Item>
						</DropdownMenu.Group>
						<DropdownMenu.Separator />
						<DropdownMenu.Group>
							<DropdownMenu.Item class="gap-2 px-2" disabled={signingOut} onSelect={signOut}
								><LogOutIcon aria-hidden="true" />{signingOut ? 'Déconnexion…' : 'Se déconnecter'}</DropdownMenu.Item
							>
						</DropdownMenu.Group>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</Sidebar.MenuItem></Sidebar.Menu
		>
		{#if signOutFailed && inlineSignOutVisible}<Alert.Root bind:ref={signOutSummary} tabindex={-1}
				><Alert.Title>Déconnexion non aboutie</Alert.Title><Alert.Description
					>Réessayez depuis le menu utilisateur.</Alert.Description
				></Alert.Root
			>{/if}
	</Sidebar.Footer>
</Sidebar.Root>

<style>
	.brand-home {
		min-height: 44px;
		display: flex;
		align-items: center;
		gap: 0.62rem;
		color: var(--sidebar-foreground);
		font: 680 1.45rem/1.1 var(--font-display);
		letter-spacing: -0.036em;
	}
	.brand-home :global(img) {
		width: 1.75rem;
		height: 1.75rem;
	}
	.sidebar-caption {
		color: var(--sidebar-muted);
		font-size: 0.75rem;
		font-weight: 550;
		margin: 0.65rem 0.75rem 0.35rem;
	}
	:global(.campus-sidebar[data-mobile='true'] > button) {
		top: calc((var(--workspace-band-height) - 44px) / 2 + env(safe-area-inset-top));
		right: 0.5rem;
		color: var(--sidebar-foreground);
		background: var(--sidebar-accent);
	}
	:global(.campus-sidebar[data-mobile='true'] [data-slot='sidebar-header']) {
		padding: env(safe-area-inset-top) 3.75rem 0 max(1rem, env(safe-area-inset-left));
		min-height: calc(var(--workspace-band-height) + env(safe-area-inset-top));
	}
	:global(.campus-sidebar [data-slot='sidebar-header']) {
		min-height: var(--workspace-band-height);
		border-bottom: 1px solid var(--sidebar-border);
	}
	:global(.campus-sidebar [data-sidebar='menu-button']) {
		color: var(--sidebar-foreground);
		font-size: 0.9rem;
		border-radius: var(--radius-control);
		gap: 0.75rem;
		min-height: 44px;
		padding-inline: 0.75rem;
	}
	:global(.campus-sidebar [data-sidebar='menu-button'] svg) {
		--icon-size: 1.2rem;
	}
	:global(.campus-sidebar :focus-visible) {
		outline-color: var(--sidebar-ring);
	}
	:global(.campus-sidebar [data-sidebar='menu-button']:is(:hover, [data-state='open'])) {
		background: var(--sidebar-accent);
	}
	:global(.campus-sidebar [data-sidebar='menu-button'][aria-current='page']) {
		background: var(--card);
		color: var(--foreground);
		font-weight: 620;
	}
	:global(.campus-sidebar [data-sidebar='menu-button'][aria-current='page'] svg) {
		color: var(--primary);
	}
	:global(.campus-sidebar [data-slot='sidebar-footer']) {
		border-top: 1px solid var(--sidebar-border);
	}
	:global(.campus-sidebar .identity-initials) {
		display: inline-grid;
		flex: none;
		place-items: center;
		width: 1.95rem;
		height: 1.95rem;
		background: var(--accent);
		color: var(--accent-foreground);
		border-radius: 50%;
		font: 600 0.76rem var(--font-ui);
	}
	.identity-label {
		min-width: 0;
		display: grid;
		line-height: 1.32;
	}
	.identity-label b {
		overflow: hidden;
		text-overflow: ellipsis;
		font-size: 0.81rem;
		font-weight: 600;
	}
	.identity-label small {
		font-size: 0.75rem;
		color: var(--sidebar-muted);
	}
	:global([data-slot='sidebar'][data-state='collapsed'] .campus-sidebar .nav-label),
	:global([data-slot='sidebar'][data-state='collapsed'] .campus-sidebar .sidebar-caption),
	:global([data-slot='sidebar'][data-state='collapsed'] .campus-sidebar .identity-label),
	:global([data-slot='sidebar'][data-state='collapsed'] .campus-sidebar .account-more) {
		display: none;
	}
	:global([data-slot='sidebar'][data-state='collapsed'] .campus-sidebar) .brand-home {
		width: 2.75rem;
		margin-inline: auto;
		justify-content: center;
	}
</style>
