import { z } from 'zod';
import { idSchema } from './contracts.js';
import { courseAnchorSchema, semesterSchema, type StudentContent } from './pedagogy.js';
import type { publicationSections, PublicationSnapshot } from './publication.js';

export type CourseTab = (typeof publicationSections)[number]['id'] | 'objectives' | 'quiz' | 'suivi';
const dossierSectionSchema = z.enum(['consignes', 'bareme', 'remise', 'fichiers']);
export type DossierSection = z.infer<typeof dossierSectionSchema>;
export type CourseDestination = {
	tab: CourseTab;
	exercise?: string;
	document?: string;
	lesson?: string;
	dossier?: string;
	section?: DossierSection;
	anchor?: string;
};
export const canonicalCourseTab = (tab: string | null) => (tab === 'consignes' || tab === 'remise' ? 'dossiers' : tab);

const label = z.string().trim().min(1).max(200);
const anchor = courseAnchorSchema.optional();
const lessonIdentity = z.union([idSchema, z.literal('general')]);
const destinationSchema = z.union([
	z
		.strictObject({ tab: z.literal('supports'), anchor, exercise: idSchema.optional(), document: idSchema.optional() })
		.refine(({ exercise, document }) => !exercise || !document),
	z
		.strictObject({
			tab: z.literal('dossiers'),
			anchor,
			dossier: idSchema.optional(),
			section: dossierSectionSchema.optional()
		})
		.refine(({ dossier, section }) => !section || Boolean(dossier)),
	z.strictObject({ tab: z.literal('suivi'), anchor, lesson: lessonIdentity.optional() }),
	z.strictObject({ tab: z.literal('ressources'), anchor }),
	z.strictObject({ tab: z.literal('objectives') })
]);
const authoredTargetSchema = z.union([destinationSchema, z.strictObject({ exerciseAnchor: courseAnchorSchema })]);
export const authoredCourseReferenceSchema = z.strictObject({ label, target: authoredTargetSchema });
export type CourseReference = { label: string; target: CourseDestination | { exerciseAnchor: string } };

const limitedRecord = <K extends z.ZodString | z.ZodUUID, V extends z.ZodType>(key: K, value: V) =>
	z.record(key, value).refine((entries) => Object.keys(entries).length <= 200, 'Limitez cette liste à 200 entrées.');
const headings = limitedRecord(z.string().min(1).max(300), courseAnchorSchema);
const download = z.strictObject({
	filename: z
		.string()
		.max(200)
		.regex(/^[\p{L}\p{N}][\p{L}\p{N} _.-]*\.[a-zA-Z0-9]+$/u),
	label
});
const presentation = {
	moduleHeadings: headings.optional(),
	pdfTemplate: z.literal('/documents/gabarit-dossier.docx').optional(),
	assessmentNote: z
		.strictObject({ lessonId: idSchema, text: z.string().trim().min(1).max(1000), anchor: courseAnchorSchema })
		.optional(),
	watchResources: z.strictObject({ lessonId: idSchema, anchor: courseAnchorSchema, title: label }).optional(),
	resourceDescriptions: limitedRecord(idSchema, z.string().trim().min(1).max(1000)).optional()
};
const readerSchema = <Target extends z.ZodType>(target: Target) => {
	const links = z.array(z.strictObject({ label, target })).max(50);
	return z.strictObject({
		...presentation,
		dossiers: limitedRecord(
			idSchema,
			z.strictObject({
				semester: semesterSchema.optional(),
				headings: headings.optional(),
				introLinks: links.optional(),
				sectionLinks: limitedRecord(courseAnchorSchema, links).optional(),
				sectionDownloads: limitedRecord(courseAnchorSchema, download).optional()
			})
		).optional(),
		exerciseLinks: limitedRecord(idSchema, links).optional(),
		lessonLinks: limitedRecord(idSchema, links).optional()
	});
};
export const publicCourseReaderSchema = readerSchema(destinationSchema);
export const moduleCourseReaderSchema = readerSchema(authoredTargetSchema).extend({
	hiddenResourceIds: z
		.array(idSchema)
		.max(200)
		.refine((ids) => new Set(ids).size === ids.length, 'Retirez les références en double.')
		.optional()
});
export type CourseReaderReferences = z.infer<typeof moduleCourseReaderSchema>;
type AuthoredReference = z.infer<typeof authoredCourseReferenceSchema>;
export const legacyCourseReaderSchema = z.strictObject({ publicId: idSchema, reader: moduleCourseReaderSchema });

export type ReaderIdentities = Record<
	'dossier' | 'exercise' | 'document' | 'lesson' | 'resource',
	ReadonlyMap<string, string>
>;
export const identityMap = (ids: Iterable<string>) => new Map(Array.from(ids, (id) => [id, id]));
export const readerIdentityMaps = (
	content: StudentContent,
	resources: { id: string }[],
	lessons: { id: string }[]
): ReaderIdentities => ({
	dossier: identityMap((content.dossiers ?? []).map(({ assessmentId }) => assessmentId)),
	exercise: identityMap(content.exercises.map(({ id }) => id)),
	document: identityMap((content.referenceDocuments ?? []).map(({ id }) => id)),
	lesson: identityMap(lessons.map(({ id }) => id)),
	resource: identityMap(resources.map(({ id }) => id))
});
const populated = <T>(entries: [string, T][]) => (entries.length ? Object.fromEntries(entries) : undefined);
export const remapCourseReader = (
	reader: CourseReaderReferences,
	ids: ReaderIdentities,
	onMissing?: () => void
): CourseReaderReferences => {
	const mappedId = (id: string, pool: ReadonlyMap<string, string>) => {
		const mapped = pool.get(id);
		if (!mapped) onMissing?.();
		return mapped;
	};
	const links = (items: AuthoredReference[] | undefined) => {
		const retained = items?.flatMap<AuthoredReference>(({ label, target }) => {
			if ('exerciseAnchor' in target) return [{ label, target }];
			const mapped = { ...target };
			for (const key of ['exercise', 'document', 'dossier', 'lesson'] as const) {
				if (!(key in target)) continue;
				const id = (target as CourseDestination)[key];
				if (!id || (key === 'lesson' && id === 'general')) continue;
				const next = mappedId(id, ids[key]);
				if (!next) return [];
				Object.assign(mapped, { [key]: next });
			}
			return [{ label, target: mapped }];
		});
		return retained?.length ? retained : undefined;
	};
	const remap = <Input, Output>(
		entries: Record<string, Input> | undefined,
		map: ReadonlyMap<string, string>,
		transform: (item: Input) => Output | undefined
	): Record<string, Output> | undefined =>
		populated(
			Object.entries(entries ?? {}).flatMap(([key, item]) => {
				const id = mappedId(key, map);
				if (!id) return [];
				const value = transform(item);
				return value !== undefined ? [[id, value]] : [];
			})
		);
	const remapLesson = <T extends { lessonId: string }>(value: T | undefined) => {
		const lessonId = value && mappedId(value.lessonId, ids.lesson);
		return value && lessonId ? { ...value, lessonId } : undefined;
	};
	const hidden = reader.hiddenResourceIds?.flatMap((key) => {
		const id = mappedId(key, ids.resource);
		return id ? [id] : [];
	});
	return {
		moduleHeadings: reader.moduleHeadings,
		pdfTemplate: reader.pdfTemplate,
		assessmentNote: remapLesson(reader.assessmentNote),
		watchResources: remapLesson(reader.watchResources),
		resourceDescriptions: remap(reader.resourceDescriptions, ids.resource, (value) => value),
		dossiers: remap(reader.dossiers, ids.dossier, ({ introLinks, sectionLinks, ...dossier }) => ({
			...dossier,
			introLinks: links(introLinks),
			sectionLinks: remap(sectionLinks, identityMap(Object.keys(sectionLinks ?? {})), links)
		})),
		exerciseLinks: remap(reader.exerciseLinks, ids.exercise, links),
		lessonLinks: remap(reader.lessonLinks, ids.lesson, links),
		hiddenResourceIds: hidden?.length ? hidden : undefined
	};
};

export const visibleCourseSnapshot = (
	snapshot: PublicationSnapshot,
	hiddenResourceIds: string[] = []
): PublicationSnapshot => {
	const hidden = new Set(hiddenResourceIds);
	if (!snapshot.resources.some(({ id }) => hidden.has(id))) return snapshot;
	const visible = (id: string) => !hidden.has(id);
	return {
		...snapshot,
		resources: snapshot.resources.filter(({ id }) => visible(id)),
		studentContent: {
			...snapshot.studentContent,
			dossiers: snapshot.studentContent.dossiers?.map((dossier) => ({
				...dossier,
				resourceIds: dossier.resourceIds.filter(visible)
			})),
			exercises: snapshot.studentContent.exercises.map((exercise) => ({
				...exercise,
				resourceIds: exercise.resourceIds?.filter(visible)
			})),
			...(snapshot.studentContent.resourceGroups && {
				resourceGroups: snapshot.studentContent.resourceGroups.flatMap((group) => {
					const resourceIds = group.resourceIds.filter(visible);
					return resourceIds.length ? [{ ...group, resourceIds }] : [];
				})
			})
		}
	};
};
