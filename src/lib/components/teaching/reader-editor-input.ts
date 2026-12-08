import { z } from 'zod';
import { courseAnchorSchema } from '#lib/domain/pedagogy.js';
import { idSchema } from '#lib/domain/contracts.js';
import {
	authoredCourseReferenceSchema,
	moduleCourseReaderSchema,
	type CourseDestination,
	type CourseReaderReferences
} from '#lib/domain/course-reader-config.js';
import type { ModuleDraft } from '#lib/teaching/types.js';

const sourceKind = z.enum(['exercise', 'lesson', 'dossier']);
const targetTab = z.enum(['supports', 'dossiers', 'ressources', 'suivi', 'objectives']);
const targetSection = z.enum(['consignes', 'bareme', 'remise', 'fichiers']);
const targetKinds = { exercise: 'supports', document: 'supports', dossier: 'dossiers', lesson: 'suivi' } as const;
const readerLinkInputSchema = z.strictObject({
	id: z.string(),
	source: z.string(),
	sourceAnchor: z.string(),
	label: z.string(),
	destination: z.string(),
	anchor: z.string(),
	section: z.string()
});
type ReaderLinkInput = z.infer<typeof readerLinkInputSchema>;
const readerPresentationSchema = moduleCourseReaderSchema.omit({
	hiddenResourceIds: true,
	exerciseLinks: true,
	lessonLinks: true
});
export const readerEditorSchema = z.strictObject({
	presentation: readerPresentationSchema.optional(),
	hiddenResourceIds: z.array(idSchema).max(200),
	links: z.array(readerLinkInputSchema)
});
export type ReaderEditorInput = z.infer<typeof readerEditorSchema>;

export const readerEditorInput = (reader: CourseReaderReferences | undefined): ReaderEditorInput => {
	const { hiddenResourceIds = [], exerciseLinks, lessonLinks, dossiers, ...presentation } = reader ?? {};
	const links: ReaderLinkInput[] = [];
	const add = (source: string, items: NonNullable<typeof exerciseLinks>[string] = [], sourceAnchor = '') => {
		for (const { label, target } of items) {
			const base = { id: `saved-reader-link-${links.length}`, source, sourceAnchor, label };
			if ('exerciseAnchor' in target) {
				links.push({ ...base, destination: 'exerciseAnchor', anchor: target.exerciseAnchor, section: '' });
				continue;
			}
			const kind = (Object.keys(targetKinds) as (keyof typeof targetKinds)[]).find(
				(key) => (target as CourseDestination)[key]
			);
			links.push({
				...base,
				destination: kind ? `${kind}:${(target as CourseDestination)[kind]}` : `tab:${target.tab}`,
				anchor: 'anchor' in target ? (target.anchor ?? '') : '',
				section: 'section' in target ? (target.section ?? '') : ''
			});
		}
	};
	for (const [id, items] of Object.entries(exerciseLinks ?? {})) add(`exercise:${id}`, items);
	for (const [id, items] of Object.entries(lessonLinks ?? {})) add(`lesson:${id}`, items);
	const dossierPresentation = Object.entries(dossiers ?? {}).map(([id, { introLinks, sectionLinks, ...value }]) => {
		add(`dossier:${id}`, introLinks);
		for (const [anchor, items] of Object.entries(sectionLinks ?? {})) add(`dossier:${id}`, items, anchor);
		return [id, value] as const;
	});
	return {
		presentation: reader
			? { ...presentation, ...(dossierPresentation.length && { dossiers: Object.fromEntries(dossierPresentation) }) }
			: undefined,
		hiddenResourceIds,
		links
	};
};

export const readerEditorChoices = (
	draft: Pick<ModuleDraft, 'studentContent' | 'contexts'>,
	assessments: { id: string; title: string }[]
) => {
	const lesson = draft.contexts
		.flatMap(({ lessons }) => lessons)
		.map(({ id, title }) => ({ value: `lesson:${id}`, label: `Séance · ${title || 'Sans intitulé'}` }));
	const exercise =
		draft.studentContent?.exercises.map(({ id, title }) => ({
			value: `exercise:${id}`,
			label: `Exercice · ${title || 'Sans intitulé'}`
		})) ?? [];
	const dossier =
		draft.studentContent?.dossiers?.map(({ assessmentId }) => ({
			value: `dossier:${assessmentId}`,
			label: `Dossier · ${assessments.find(({ id }) => id === assessmentId)?.title || 'Sans intitulé'}`
		})) ?? [];
	const documents =
		draft.studentContent?.referenceDocuments?.map(({ id, title, status }) => ({
			value: `document:${id}`,
			label: `Document · ${title}${status === 'draft' ? ' (brouillon)' : ''}`
		})) ?? [];
	return { sources: [...exercise, ...dossier, ...lesson], targets: [...exercise, ...dossier, ...lesson, ...documents] };
};

type Field = keyof ReaderLinkInput;
export const readerDraft = (
	input: ReaderEditorInput,
	module: Pick<ModuleDraft, 'studentContent' | 'contexts' | 'resources'>,
	issue?: (path: (string | number)[], message: string) => void
): CourseReaderReferences | undefined => {
	if (!input.presentation && !input.links.length && !input.hiddenResourceIds.length) return undefined;
	const { sources, targets } = readerEditorChoices(module, []);
	const sourceIds = new Set(sources.map(({ value }) => value));
	const targetIds = new Set([...targets.map(({ value }) => value), 'lesson:general']);
	const reader: CourseReaderReferences = structuredClone(input.presentation ?? {});
	const resources = new Set(module.resources.map(({ id }) => id));
	reader.hiddenResourceIds = input.hiddenResourceIds.filter((id) => resources.has(id));
	for (const [index, row] of input.links.entries()) {
		const invalid = (field: Field, message: string) => issue?.(['readerSettings', 'links', index, field], message);
		const [kind, id] = row.source.split(':');
		const source = sourceKind.safeParse(kind);
		if (!source.success || !idSchema.safeParse(id).success) {
			invalid('source', 'Choisissez où afficher le renvoi.');
			continue;
		}
		if (!sourceIds.has(row.source)) continue;
		const [destinationKind, destinationId] = row.destination.split(':');
		const anchor = row.anchor.trim();
		const sourceAnchor = source.data === 'dossier' ? row.sourceAnchor.trim() : '';
		if (anchor && !courseAnchorSchema.safeParse(anchor).success) {
			invalid('anchor', 'Utilisez une ancre composée de lettres minuscules, de chiffres ou de tirets.');
			continue;
		}
		if (sourceAnchor && !courseAnchorSchema.safeParse(sourceAnchor).success) {
			invalid('sourceAnchor', 'Utilisez une ancre composée de lettres minuscules, de chiffres ou de tirets.');
			continue;
		}
		const label = row.label.trim();
		if (!label || label.length > 200) {
			invalid('label', 'Renseignez un intitulé de 1 à 200 caractères.');
			continue;
		}
		let target: CourseDestination | { exerciseAnchor: string };
		if (destinationKind === 'exerciseAnchor' && anchor) target = { exerciseAnchor: anchor };
		else if (destinationKind === 'tab' && targetTab.safeParse(destinationId).success) {
			const tab = targetTab.parse(destinationId);
			target = { tab, ...(tab !== 'objectives' && anchor && { anchor }) };
		} else if (Object.hasOwn(targetKinds, destinationKind)) {
			if (!targetIds.has(row.destination)) continue;
			const key = destinationKind as keyof typeof targetKinds;
			const section = targetSection.safeParse(row.section);
			target = {
				tab: targetKinds[key],
				[key]: destinationId,
				...(anchor && { anchor }),
				...(key === 'dossier' && section.success && { section: section.data })
			};
		} else {
			invalid(
				destinationKind === 'exerciseAnchor' ? 'anchor' : 'destination',
				'Choisissez une destination et renseignez son ancre si nécessaire.'
			);
			continue;
		}
		const link = authoredCourseReferenceSchema.safeParse({ label, target });
		if (!link.success) {
			invalid('destination', 'Choisissez une destination valide dans ce module.');
			continue;
		}
		const entry = link.data;
		if (source.data === 'dossier') {
			const dossier = ((reader.dossiers ??= {})[id] ??= {});
			if (sourceAnchor) {
				const sections = (dossier.sectionLinks ??= {});
				const links = Object.hasOwn(sections, sourceAnchor) ? sections[sourceAnchor] : [];
				sections[sourceAnchor] = [...links, entry];
			} else (dossier.introLinks ??= []).push(entry);
		} else {
			const property = source.data === 'exercise' ? 'exerciseLinks' : 'lessonLinks';
			((reader[property] ??= {})[id] ??= []).push(entry);
		}
	}
	if (reader.dossiers)
		for (const id of Object.keys(reader.dossiers)) if (!sourceIds.has(`dossier:${id}`)) delete reader.dossiers[id];
	for (const key of ['assessmentNote', 'watchResources'] as const) {
		const value = reader[key];
		if (value && !sourceIds.has(`lesson:${value.lessonId}`)) delete reader[key];
	}
	if (reader.resourceDescriptions)
		for (const id of Object.keys(reader.resourceDescriptions))
			if (!resources.has(id)) delete reader.resourceDescriptions[id];
	const parsed = moduleCourseReaderSchema.safeParse(reader);
	if (!parsed.success)
		issue?.(['readerSettings', 'links'], 'Vérifiez les destinations et le nombre de renvois par élément.');
	return parsed.success ? parsed.data : undefined;
};
