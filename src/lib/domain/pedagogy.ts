import { z } from 'zod';
import { externalLinkSchema, idSchema } from './contracts.js';

const distinctIds = (maximum: number) =>
	z
		.array(idSchema)
		.max(maximum)
		.refine((ids) => new Set(ids).size === ids.length, 'Retirez les références en double.');
export const exerciseIdsSchema = distinctIds(100);
const resourceIdsSchema = distinctIds(200);
const label = z.string().trim().min(1).max(200);
export const semesterSchema = z.enum(['S1', 'S2']);
export const courseAnchorSchema = z.string().regex(/^[a-z][a-z0-9-]{0,95}$/);
const referenceTargetSchema = z.strictObject({
	documentId: idSchema,
	sectionId: courseAnchorSchema.optional()
});
const referenceLinkSchema = referenceTargetSchema.extend({ label });
const workshopLinkSchema = z.strictObject({
	label,
	target: z.discriminatedUnion('kind', [
		referenceTargetSchema.extend({ kind: z.literal('reference') }),
		z.strictObject({
			kind: z.literal('dossier'),
			assessmentId: idSchema,
			section: z.enum(['consignes', 'bareme', 'remise', 'fichiers']).optional()
		})
	])
});
export const referenceSectionSchema = z.strictObject({
	id: courseAnchorSchema,
	markdown: z
		.string()
		.max(20000)
		.regex(/^#{1,6}[ \t]+\S[^\r\n]*/),
	collapsed: z.boolean().optional(),
	legacyAnchors: z.array(courseAnchorSchema).max(50).optional()
});
const unique = (ids: string[]) => ids.length === new Set(ids).size;
export const referenceDocumentSchema = z.strictObject({
	id: idSchema,
	title: label,
	semester: semesterSchema,
	status: z.enum(['draft', 'published']),
	sections: z
		.array(referenceSectionSchema)
		.min(1)
		.max(50)
		.refine((sections) => unique(sections.map(({ id }) => id)), 'Chaque section doit avoir une ancre distincte.')
});
export const dossierGroupSchema = z.strictObject({
	groupId: idSchema,
	publicTitle: label.optional(),
	summary: z.string().trim().min(1).max(1000).optional()
});
const dossierSubmissionSchema = z.strictObject({
	body: z.string().max(10000),
	platform: label.optional(),
	assignmentLabel: label.optional(),
	assignmentUrl: externalLinkSchema.optional()
});
const templateUrlSchema = z.union([
	externalLinkSchema,
	z.string().regex(/^\/documents\/[a-zA-Z0-9][a-zA-Z0-9_-]*\.[a-zA-Z0-9]+$/)
]);
const dossierGuidanceSchema = z.strictObject({
	gradingRules: z.string().max(20000),
	pdfLayout: z.string().max(20000),
	templateUrl: templateUrlSchema.optional()
});
export const resourceGroupSchema = z.strictObject({
	id: courseAnchorSchema,
	label,
	resourceIds: resourceIdsSchema
});
export const dossierSchema = z.strictObject({
	assessmentId: idSchema,
	instructions: z.string().max(20000),
	resourceIds: resourceIdsSchema,
	semester: semesterSchema.optional(),
	subject: z.string().max(20000).optional(),
	subjectReference: referenceLinkSchema.optional(),
	instructionsSupplement: z.string().max(20000).optional(),
	groups: z
		.array(dossierGroupSchema)
		.max(100)
		.refine(
			(groups) => unique(groups.map(({ groupId }) => groupId)),
			'Chaque groupe doit avoir une identité distincte.'
		)
		.optional(),
	submission: dossierSubmissionSchema.optional()
});
// Only deliberately public exercise material uses this format. Graded questions never enter a course snapshot.
const practiceAnswer = z.string().trim().min(1).max(500);
export const practiceQuestionSchema = z
	.strictObject({
		id: idSchema,
		prompt: z.string().trim().min(1).max(2000),
		answer: practiceAnswer,
		alternatives: z.array(practiceAnswer).min(1).max(4),
		explanation: z.string().trim().min(1).max(2000)
	})
	.refine((row) => unique([row.answer, ...row.alternatives].map((value) => value.toLocaleLowerCase('fr'))), {
		path: ['alternatives'],
		message: 'Proposez des réponses différentes.'
	});
export type PracticeQuestion = z.infer<typeof practiceQuestionSchema>;
export const exerciseSchema = z.strictObject({
	practice: z
		.array(practiceQuestionSchema)
		.max(12)
		.refine((rows) => unique(rows.map((q) => q.id)))
		.optional(),
	id: idSchema,
	title: z.string().trim().min(1).max(200),
	instructions: z.string().max(20000),
	solution: z.string().max(20000),
	code: z.string().max(20000).default(''),
	semester: semesterSchema.nullish(),
	resourceIds: resourceIdsSchema.optional(),
	links: z.array(workshopLinkSchema).max(50).optional()
});
export const studentContentSchema = z.strictObject({
	instructions: z.string().max(20000).default(''),
	projectInstructions: z.string().max(20000).default(''),
	dossiers: z
		.array(dossierSchema)
		.max(100)
		.refine(
			(dossiers) => new Set(dossiers.map((dossier) => dossier.assessmentId)).size === dossiers.length,
			'Rattachez chaque dossier à une évaluation différente.'
		)
		.optional(),
	exercises: z
		.array(exerciseSchema)
		.max(100)
		.refine(
			(items) => items.reduce((sum, e) => sum + (e.practice?.length ?? 0), 0) <= 100,
			'Limite de 100 questions d’entraînement par cours.'
		)
		.refine(
			(exercises) => new Set(exercises.map((exercise) => exercise.id)).size === exercises.length,
			'Chaque exercice doit avoir une identité distincte.'
		)
		.default([]),
	referenceDocuments: z
		.array(referenceDocumentSchema)
		.max(100)
		.refine((documents) => unique(documents.map(({ id }) => id)), 'Chaque document doit avoir une identité distincte.')
		.refine(
			(documents) =>
				unique(documents.flatMap(({ sections }) => sections.flatMap(({ legacyAnchors }) => legacyAnchors ?? []))),
			'Chaque ancienne ancre doit avoir une seule destination.'
		)
		.optional(),
	dossierGuidance: dossierGuidanceSchema.optional(),
	lessonSemesters: z.record(idSchema, semesterSchema).optional(),
	resourceGroups: z
		.array(resourceGroupSchema)
		.max(200)
		.refine((groups) => unique(groups.map(({ id }) => id)), 'Chaque groupe de liens doit avoir une ancre distincte.')
		.refine(
			(groups) => unique(groups.flatMap(({ resourceIds }) => resourceIds)),
			'Rangez chaque lien dans un seul groupe.'
		)
		.optional()
});
export type StudentContent = z.infer<typeof studentContentSchema>;
export const publicStudentContentSchema = studentContentSchema.omit({ lessonSemesters: true }).extend({
	dossiers: z
		.array(dossierSchema.omit({ groups: true }))
		.max(100)
		.refine((dossiers) => unique(dossiers.map(({ assessmentId }) => assessmentId)))
		.optional(),
	referenceDocuments: studentContentSchema.shape.referenceDocuments
		.unwrap()
		.refine((documents) => documents.every(({ status }) => status === 'published'))
		.optional()
});
export const emptyStudentContent = (): StudentContent => ({
	instructions: '',
	projectInstructions: '',
	exercises: []
});

export const checkResourceReferences = (content: StudentContent, resources: { id: string }[], ctx: z.RefinementCtx) => {
	const ids = new Set(resources.map((resource) => resource.id));
	for (const key of ['dossiers', 'exercises'] as const) {
		for (const [index, item] of (content[key] ?? []).entries()) {
			if (item.resourceIds?.some((id) => !ids.has(id))) {
				ctx.addIssue({
					code: 'custom',
					path: ['studentContent', key, index, 'resourceIds'],
					message: 'Choisissez un lien étudiant de ce module.'
				});
			}
		}
	}
	for (const [index, group] of (content.resourceGroups ?? []).entries()) {
		if (group.resourceIds.some((id) => !ids.has(id)))
			ctx.addIssue({
				code: 'custom',
				path: ['studentContent', 'resourceGroups', index, 'resourceIds'],
				message: 'Choisissez des liens étudiants de ce module.'
			});
	}
};

export const checkCourseReferences = (content: StudentContent, ctx: z.RefinementCtx) => {
	const documents = new Map((content.referenceDocuments ?? []).map((document) => [document.id, document]));
	const dossierIds = new Set((content.dossiers ?? []).map(({ assessmentId }) => assessmentId));
	const hasReference = ({ documentId, sectionId }: z.infer<typeof referenceTargetSchema>) => {
		const document = documents.get(documentId);
		return document && (sectionId === undefined || document.sections.some(({ id }) => id === sectionId));
	};
	const missingTarget = (path: (string | number)[]) =>
		ctx.addIssue({
			code: 'custom',
			path: ['studentContent', ...path],
			message: 'Choisissez une destination de ce module.'
		});
	for (const [index, { subjectReference }] of (content.dossiers ?? []).entries())
		if (subjectReference && !hasReference(subjectReference)) missingTarget(['dossiers', index, 'subjectReference']);
	for (const [index, { links }] of content.exercises.entries())
		for (const [linkIndex, { target }] of (links ?? []).entries()) {
			const available = target.kind === 'reference' ? hasReference(target) : dossierIds.has(target.assessmentId);
			if (!available) missingTarget(['exercises', index, 'links', linkIndex, 'target']);
		}
};

export const checkLessonSemesters = (content: StudentContent, lessonIds: string[], ctx: z.RefinementCtx) => {
	const available = new Set(lessonIds);
	for (const id of Object.keys(content.lessonSemesters ?? {}))
		if (!available.has(id))
			ctx.addIssue({
				code: 'custom',
				path: ['studentContent', 'lessonSemesters', id],
				message: 'Choisissez une séance de ce module.'
			});
};

export const dossierGroupsMatch = (
	content: StudentContent,
	assessments: { id: string; groups: { id: string }[] }[]
) => {
	const assessmentGroups = new Map(assessments.map(({ id, groups }) => [id, new Set(groups.map((group) => group.id))]));
	return (content.dossiers ?? []).every(({ assessmentId, groups }) =>
		(groups ?? []).every(({ groupId }) => assessmentGroups.get(assessmentId)?.has(groupId))
	);
};

export const checkLessonExercises = (
	content: StudentContent,
	lessons: { exerciseIds?: string[] }[],
	path: (string | number)[],
	ctx: z.RefinementCtx
) => {
	const available = new Set(content.exercises.map((exercise) => exercise.id));
	const assigned = new Set<string>();
	for (const [index, lesson] of lessons.entries()) {
		for (const id of lesson.exerciseIds ?? []) {
			if (!available.has(id) || assigned.has(id)) {
				ctx.addIssue({
					code: 'custom',
					path: [...path, index, 'exerciseIds'],
					message: 'Choisissez une activité de ce module rattachée à une seule séance.'
				});
			}
			assigned.add(id);
		}
	}
};
