import type { ModuleSummary } from './types.js';
import { localSearch } from './workspace-search.js';

export type ModuleLibraryFilter = 'all' | 'review' | 'unassigned' | 'paused';

export const filterModules = (
	modules: ModuleSummary[],
	query: string,
	filter: ModuleLibraryFilter
): ModuleSummary[] => {
	const matches = localSearch(query);
	return modules.filter((module) => {
		const matchesState =
			filter === 'all' ||
			(filter === 'review' && module.needsReview) ||
			(filter === 'unassigned' && module.classes.length === 0) ||
			(filter === 'paused' && module.paused);
		return (
			Boolean(matchesState) &&
			matches([module.title, ...module.classes.flatMap((item) => [item.name, item.academicYear])].join(' '))
		);
	});
};
