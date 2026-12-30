import { createContext } from 'svelte';

export interface CourseRemoval {
	trigger: HTMLElement;
	title: string;
	description: string;
	privateOnly?: boolean;
	returnId: string;
	remove: () => void;
}

export const [getCourseRemoval, setCourseRemoval] = createContext<(request: CourseRemoval) => void>();
