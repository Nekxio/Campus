import type { ModuleLibraryFilter } from '#lib/teaching/module-library.js';
import { afterNavigate } from '$app/navigation';
import { createContext, onMount } from 'svelte';
import { SIDEBAR_COOKIE_NAME } from '#lib/components/ui/sidebar/constants.js';

type WorkspaceNavigation = {
	sidebarOpen: boolean;
	commandsOpen: boolean;
	commandsReady: boolean;
	libraryReturn?: { query: string; filter: ModuleLibraryFilter; classId: string };
	gradingReturn?: { contextId: string; view: string; search: string; filter: string; limit: number };
};

const [getNavigation, setNavigation] = createContext<WorkspaceNavigation>();

export const useWorkspaceNavigation = () => getNavigation();

export const initializeWorkspaceNavigation = () => {
	const navigation = $state<WorkspaceNavigation>({ sidebarOpen: true, commandsOpen: false, commandsReady: false });
	onMount(() => {
		if (document.cookie.split('; ').includes(`${SIDEBAR_COOKIE_NAME}=false`)) navigation.sidebarOpen = false;
	});
	// A roster query can contain a name. Keep it only for the trip through the correction, never in a Kit snapshot.
	afterNavigate(({ to }) => {
		if (to?.route.id !== '/enseignant/modules/nouveau') navigation.libraryReturn = undefined;
		if (to?.route.id !== '/enseignant/notation/[contextId]/[studentId]') navigation.gradingReturn = undefined;
	});
	return setNavigation(navigation);
};
