export type WorkspaceSearchResult = { kind: string; title: string; context: string; href: string };

export const normalizeSearch = (text: string) =>
	text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLocaleLowerCase('fr');

export const searchTerms = (query: string) =>
	normalizeSearch(query.slice(0, 100)).trim().split(/\s+/u).filter(Boolean).slice(0, 10);
