export type WorkspaceSearchResult = { kind: string; title: string; context: string; href: string };

export const normalizeSearch = (text: string) =>
	text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLocaleLowerCase('fr');

export const searchTerms = (query: string) =>
	normalizeSearch(query.slice(0, 100)).trim().split(/\s+/u).filter(Boolean).slice(0, 10);

// Local filters use the whole input, without the command palette's request limits.
export const localSearch = (query: string) => {
	const terms = normalizeSearch(query).replaceAll('’', "'").split(/\s+/u).filter(Boolean);
	return (text: string) => {
		if (!terms.length) return true;
		const normalized = normalizeSearch(text).replaceAll('’', "'");
		return terms.every((term) => normalized.includes(term));
	};
};
