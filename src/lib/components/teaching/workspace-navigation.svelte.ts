import { createContext } from 'svelte';

type WorkspaceNavigation = { sidebarOpen: boolean; commandsOpen: boolean; commandsReady: boolean };

const [getNavigation, setNavigation] = createContext<WorkspaceNavigation>();

export const useWorkspaceNavigation = () => getNavigation();

export const initializeWorkspaceNavigation = () => {
	const navigation = $state<WorkspaceNavigation>({ sidebarOpen: true, commandsOpen: false, commandsReady: false });
	return setNavigation(navigation);
};
