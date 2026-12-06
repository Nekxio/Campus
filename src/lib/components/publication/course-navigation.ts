import { publicationSections } from '#lib/domain/publication.js';
import {
	canonicalCourseTab,
	type CourseDestination,
	type CourseTab,
	type DossierSection
} from '#lib/domain/course-reader-config.js';
import type { CourseSupportScope, CourseSupportSelection } from './course-presentation.js';
import { publicationSectionFromHash } from './section-navigation.js';

export type CourseLocation = Partial<CourseDestination> & { supports: CourseSupportSelection; documentOrigin?: string };
type CourseUrl = Pick<URL, 'href' | 'pathname' | 'search' | 'hash'> & { searchParams: Pick<URLSearchParams, 'get'> };
type CourseLinkOptions = { documentOrigin?: string; clearSupports?: boolean; serverPreview?: boolean };

const tabs = new Set<string>(['objectives', 'quiz', ...publicationSections.map(({ id }) => id)]);
const dossierSections = new Set<string>(['consignes', 'bareme', 'remise', 'fichiers']);
const supportScopes = new Set(['all', 'documents', 'workshops', 'S1', 'S2']);
const anchorPattern = /^[a-z][a-z0-9-]{0,95}$/;
const detailKeys = ['atelier', 'doc', 'seance', 'dossier', 'ancre', 'origine'];

export const courseLocation = (url: CourseUrl, previewPrefix?: string): CourseLocation => {
	const search = url.searchParams;
	const rawTab = previewPrefix && url.hash ? url.hash.slice(previewPrefix.length + 2) : search.get('tab');
	const tab = previewPrefix
		? publicationSectionFromHash(url.hash || `#${previewPrefix}-${rawTab}`, previewPrefix)
		: canonicalCourseTab(rawTab);
	const anchor = previewPrefix ? search.get('ancre') : url.hash.slice(1);
	const section = search.get(previewPrefix ? 'partie' : 'section');
	const scope = search.get('scope') ?? 'all';
	const page = Number(search.get('page'));
	const document = search.get('doc') || undefined;
	return {
		tab: tab && tabs.has(tab) ? (tab as CourseTab) : undefined,
		exercise: search.get('atelier') || undefined,
		document,
		documentOrigin: document ? search.get('origine') || undefined : undefined,
		lesson: search.get('seance') || undefined,
		dossier: search.get('dossier') || undefined,
		section:
			section && dossierSections.has(section)
				? (section as DossierSection)
				: rawTab === 'remise' && search.get('dossier')
					? 'remise'
					: undefined,
		anchor: anchor && anchorPattern.test(anchor) ? anchor : undefined,
		supports: {
			query: search.get('q') ?? '',
			scope: supportScopes.has(scope) || scope.startsWith('lesson:') ? (scope as CourseSupportScope) : 'all',
			page: Number.isSafeInteger(page) && page > 0 ? page : 1
		}
	};
};

export const coursePath = (url: CourseUrl) => `${url.pathname}${url.search}${url.hash}`;

export const courseReferenceRowId = (idPrefix: string, documentId: string) => `${idPrefix}-document-${documentId}`;

export const courseUrl = (
	current: CourseUrl,
	destination: CourseDestination,
	previewPrefix?: string,
	{ documentOrigin, clearSupports, serverPreview }: CourseLinkOptions = {}
) => {
	const url = new URL(current.href);
	const search = url.searchParams;
	for (const key of detailKeys) search.delete(key);
	if (clearSupports) for (const key of ['q', 'scope', 'page']) search.delete(key);
	const sectionKey = previewPrefix ? 'partie' : 'section';
	search.delete(sectionKey);
	if (previewPrefix) {
		if (serverPreview) search.set('tab', destination.tab);
		else search.delete('tab');
		url.hash = `${previewPrefix}-${destination.tab}`;
		if (destination.anchor) search.set('ancre', destination.anchor);
	} else {
		search.set('tab', destination.tab);
		url.hash = destination.anchor ?? '';
	}
	if (destination.exercise) search.set('atelier', destination.exercise);
	if (destination.document) {
		search.set('doc', destination.document);
		if (documentOrigin) search.set('origine', documentOrigin);
	}
	if (destination.lesson) search.set('seance', destination.lesson);
	if (destination.dossier) search.set('dossier', destination.dossier);
	if (destination.section) search.set(sectionKey, destination.section);
	return coursePath(url);
};

export const courseSupportsUrl = (current: CourseUrl, { query, scope, page }: CourseSupportSelection) => {
	const url = new URL(current.href);
	const search = url.searchParams;
	for (const [key, value] of [
		['q', query],
		['scope', scope === 'all' ? '' : scope],
		['page', page > 1 ? String(page) : '']
	]) {
		if (value) search.set(key, value);
		else search.delete(key);
	}
	return coursePath(url);
};

export type CourseHref = (destination: CourseDestination, options?: CourseLinkOptions) => string;
export type CourseLinkClick = (event: MouseEvent) => void;
