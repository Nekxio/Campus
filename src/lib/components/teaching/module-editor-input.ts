import { z } from 'zod';
import { preparationReferences, preparationSchema, type PlanStep, type Preparation } from '#lib/domain/contracts.js';
import { emptyStudentContent, studentContentSchema } from '#lib/domain/pedagogy.js';
import { moduleDraftSchema, validationFields } from '#lib/domain/teaching.js';
import { fromDateInput, toDateInput } from '#lib/teaching/calendar.js';
import type { ModuleDetail, ModuleDraft } from '#lib/teaching/types.js';
import { readerDraft, readerEditorInput, readerEditorSchema, type ReaderEditorInput } from './reader-editor-input.js';
export type ModuleEditorInput = Omit<ModuleDraft, 'objectives' | 'preparation' | 'studentContent' | 'reader'> & {
	studentContent: import('#lib/domain/pedagogy.js').StudentContent;
	objectives: string;
	readerSettings: ReaderEditorInput;
	addClassId: string;
	preparation: {
		sourceLinks: { id: string; label: string; url: string }[];
		progression: PlanStep[];
		workDrafts: NonNullable<Preparation['workDrafts']>;
	};
};

type SavedModuleDates = Record<string, Record<'startsAt' | 'endsAt', { local: string; instant: string }>>;

export const savedModuleDates = (module: ModuleDetail | null): SavedModuleDates =>
	Object.fromEntries(
		(module?.contexts ?? []).flatMap((context) =>
			context.lessons.map((lesson) => [
				lesson.id,
				{
					startsAt: { local: toDateInput(lesson.startsAt), instant: lesson.startsAt },
					endsAt: { local: toDateInput(lesson.endsAt), instant: lesson.endsAt }
				}
			])
		)
	);

export const toModuleEditorInput = (module: ModuleDetail | null, originClassId = ''): ModuleEditorInput => ({
	title: module?.title ?? '',
	description: module?.description ?? '',
	objectives: module?.objectives.join('\n') ?? '',
	readerSettings: readerEditorInput(module?.reader),
	sourcePath: module?.sourcePath ?? '',
	studentContent: structuredClone(module?.studentContent ?? emptyStudentContent()),
	addClassId: module ? '' : originClassId,
	preparation: {
		progression: structuredClone(module?.preparation.progression ?? []),
		workDrafts: structuredClone(module?.preparation.workDrafts ?? []),
		sourceLinks: (module?.preparation.sourceLinks ?? []).map((link, index) => ({
			...link,
			id: `private-source-${index}`
		}))
	},
	resources: (module?.resources ?? []).map((row) => ({ ...row })),
	contexts: (module?.contexts ?? []).map((context) => ({
		...context,
		lessons: context.lessons.map((lesson) => ({
			...lesson,
			startsAt: toDateInput(lesson.startsAt),
			endsAt: toDateInput(lesson.endsAt)
		}))
	}))
});

export const toModuleDraft = (
	input: ModuleEditorInput,
	savedDates: SavedModuleDates,
	issue?: (path: (string | number)[], message: string) => void
): ModuleDraft => ({
	title: input.title,
	description: input.description,
	objectives: input.objectives
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean),
	sourcePath: input.sourcePath,
	studentContent: structuredClone(input.studentContent),
	...((input.readerSettings.presentation ||
		input.readerSettings.links.length ||
		input.readerSettings.hiddenResourceIds.length) && {
		reader: readerDraft(input.readerSettings, input, issue)
	}),
	preparation: {
		...preparationReferences(input.preparation.sourceLinks.map(({ label, url }) => ({ label, url }))),
		progression: input.preparation.progression,
		workDrafts: input.preparation.workDrafts
	},
	resources: input.resources.map((row) => ({ ...row })),
	contexts: input.contexts.map((context, contextIndex) => ({
		...context,
		lessons: context.lessons.map((lesson, lessonIndex) => {
			const dates = { startsAt: '', endsAt: '' };
			for (const field of ['startsAt', 'endsAt'] as const) {
				const raw = lesson[field];
				const saved = savedDates[lesson.id]?.[field];
				if (saved?.local === raw) dates[field] = saved.instant;
				else if (raw) {
					try {
						dates[field] = fromDateInput(raw);
					} catch {
						issue?.(
							['contexts', contextIndex, 'lessons', lessonIndex, field],
							'Cette heure n’existe pas ou est ambiguë lors du changement d’heure. Choisissez une autre heure.'
						);
					}
				}
			}
			return { ...lesson, ...dates };
		})
	}))
});

export const moduleEditorFingerprint = (input: ModuleEditorInput) => {
	const comparable = {
		...input,
		preparation: {
			...input.preparation,
			// Private reference IDs are UI keys, absent from the saved domain payload.
			sourceLinks: input.preparation.sourceLinks.map(({ label, url }) => ({ label, url }))
		},
		readerSettings: {
			...input.readerSettings,
			links: input.readerSettings.links.map(({ source, sourceAnchor, label, destination, anchor, section }) => ({
				source,
				sourceAnchor,
				label,
				destination,
				anchor,
				section
			}))
		}
	};
	return JSON.stringify(comparable, (_key, value: unknown) =>
		value && typeof value === 'object' && !Array.isArray(value)
			? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
			: value
	);
};

export const friendlyModuleFields = (values: Record<string, string>): Record<string, string> =>
	Object.fromEntries(
		Object.entries(values).map(([path, message]) => {
			if (path.endsWith('.url')) return [path, 'Renseignez un lien HTTPS valide, sans identifiant ni mot de passe.'];
			if (path.endsWith('.startsAt')) return [path, 'Renseignez la date et l’heure de début.'];
			if (path.endsWith('.endsAt') && message !== 'La fin doit suivre le début.')
				return [path, 'Renseignez la date et l’heure de fin.'];
			if (path === 'title' || path.endsWith('.title') || path.endsWith('.label'))
				return [path, 'Renseignez un intitulé de 1 à 200 caractères.'];
			return [path, message];
		})
	);

const lessonInputSchema = z.strictObject({
	id: z.string(),
	title: z.string(),
	startsAt: z.string(),
	endsAt: z.string(),
	recap: z.string(),
	toDo: z.string(),
	stepId: z.string().nullish(),
	exerciseIds: z.array(z.string()).optional()
});

export const createModuleEditorSchema = (getSavedDates: () => SavedModuleDates) =>
	z
		.strictObject({
			title: z.string(),
			description: z.string(),
			objectives: z.string(),
			sourcePath: z.string(),
			addClassId: z.string(),
			preparation: z.strictObject({
				progression: preparationSchema.shape.progression.unwrap(),
				workDrafts: preparationSchema.shape.workDrafts.unwrap(),
				sourceLinks: z.array(z.strictObject({ id: z.string(), label: z.string(), url: z.string() }))
			}),
			studentContent: studentContentSchema,
			readerSettings: readerEditorSchema,
			resources: z.array(
				z.strictObject({
					id: z.string(),
					label: z.string(),
					url: z.string(),
					kind: z.enum(['course', 'instructions', 'rubric', 'resource'])
				})
			),
			contexts: z.array(
				z.strictObject({
					id: z.string(),
					classId: z.string(),
					expectedRevision: z.number().optional(),
					lessons: z.array(lessonInputSchema)
				})
			)
		})
		.superRefine((input, context) => {
			const dateIssues: string[] = [];
			const draft = toModuleDraft(input, getSavedDates(), (path, message) => {
				dateIssues.push(path.join('.'));
				context.addIssue({ code: 'custom', path, message });
			});
			const parsed = moduleDraftSchema.safeParse(draft);
			if (!parsed.success) {
				for (const [path, message] of Object.entries(friendlyModuleFields(validationFields(parsed.error)))) {
					if (dateIssues.includes(path)) continue;
					context.addIssue({
						code: 'custom',
						path: path.startsWith('objectives')
							? ['objectives']
							: path.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part)),
						message
					});
				}
			}
		});
