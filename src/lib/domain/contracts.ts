import { z } from 'zod';

export const academicYearSchema = z
	.string()
	.regex(/^\d{4}-\d{4}$/)
	.refine((year) => {
		const [start, end] = year.split('-').map(Number);
		return end === start + 1;
	}, 'Expected two consecutive academic years.');
export const idSchema = z.uuid();
export const revisionSchema = z.int().positive();
const label = z.string().trim().min(1).max(200);
export const externalLinkSchema = z.url().refine((value) => {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	return url.protocol === 'https:' && !url.username && !url.password;
}, 'Use an HTTPS link without credentials.');
export const assessmentStatusSchema = z.enum(['to_evaluate', 'graded', 'absent_unjustified', 'absent_justified']);
export type AssessmentStatus = z.infer<typeof assessmentStatusSchema>;
export const assessmentKindSchema = z.enum(['quiz', 'project', 'oral', 'other']);
export const resourceKindSchema = z.enum(['course', 'instructions', 'rubric', 'resource']);
export const resourceSchema = z.strictObject({
	id: idSchema,
	label,
	url: externalLinkSchema,
	kind: resourceKindSchema
});
export type Resource = z.infer<typeof resourceSchema>;

const distinct = (ids: string[]) => new Set(ids).size === ids.length;
const step = z.strictObject({
	id: idSchema,
	title: label,
	exerciseIds: z.array(idSchema).max(100).refine(distinct),
	resourceIds: z.array(idSchema).max(200).refine(distinct),
	quizLineIds: z.array(idSchema).max(100).refine(distinct)
});
export type PlanStep = z.infer<typeof step>;
export const workDraftSchema = z.strictObject({
	id: idSchema,
	title: label,
	instructions: z.string().max(12000),
	deliverables: z.string().max(10000),
	criteria: z.string().max(7000),
	url: z.union([z.literal(''), externalLinkSchema])
});
export const preparationSchema = z.strictObject({
	progression: z
		.array(step)
		.max(200)
		.refine((rows) => distinct(rows.map((row) => row.id)))
		.refine(
			(rows) => distinct(rows.flatMap((row) => row.quizLineIds)),
			'Associez chaque quiz à une seule séance de la progression.'
		)
		.optional(),
	workDrafts: z
		.array(workDraftSchema)
		.max(20)
		.refine((rows) => distinct(rows.map((row) => row.id)))
		.optional(),
	// Keep legacy fields for exact import retries without restoring the retired texts.
	framing: z.string().max(20000).default(''),
	nextSteps: z.string().max(20000).default(''),
	sourceLinks: z
		.array(z.strictObject({ label, url: externalLinkSchema }))
		.max(100)
		.default([])
});
export type Preparation = z.infer<typeof preparationSchema>;
export const preparationReferences = (
	sourceLinks: Preparation['sourceLinks'],
	content?: Pick<Preparation, 'progression' | 'workDrafts'>
): Preparation => ({
	...(content?.progression?.length && { progression: content.progression }),
	...(content?.workDrafts?.length && { workDrafts: content.workDrafts }),
	framing: '',
	nextSteps: '',
	sourceLinks
});

// Formulas are structured data. No expressions or executable strings are accepted.
const componentSchema = z.strictObject({
	assessmentIds: z
		.array(idSchema)
		.min(1)
		.max(100)
		.refine((ids) => new Set(ids).size === ids.length),
	weight: z.number().positive().max(100)
});
export const resultRuleSchema = z.discriminatedUnion('kind', [
	z.strictObject({
		kind: z.literal('points_ratio'),
		assessmentIds: componentSchema.shape.assessmentIds
	}),
	z.strictObject({
		kind: z.literal('weighted'),
		components: z.array(componentSchema).min(1).max(100),
		// Optional authoring mode; existing weighted rules keep their exact meaning.
		sectionPoints: z
			.strictObject({
				quizMaxima: z
					.array(z.strictObject({ assessmentId: idSchema, maxPoints: z.int().positive().max(1000000) }))
					.max(100)
			})
			.optional()
	})
]);
export type ResultRule = z.infer<typeof resultRuleSchema>;

export const correctionProposalSchema = z
	.strictObject({
		version: z.literal(1),
		contextId: idSchema,
		studentId: idSchema,
		assessmentId: idSchema,
		rubricRevision: revisionSchema,
		correctionRevision: revisionSchema,
		scores: z.array(z.strictObject({ lineId: idSchema, points: z.int().nonnegative() })).max(1000),
		semesterComment: z.string().max(10000).optional()
	})
	.refine(
		(proposal) => new Set(proposal.scores.map((score) => score.lineId)).size === proposal.scores.length,
		'A scoring line can only appear once.'
	);
export type CorrectionProposal = z.infer<typeof correctionProposalSchema>;

// Explicit student-facing projection: private preparation, names and grades are never fields here.
export const modulePublicationSchema = z.strictObject({
	version: z.literal(1),
	title: label,
	description: z.string().max(20000),
	resources: z.array(resourceSchema).max(200),
	deadlines: z
		.array(
			z.strictObject({
				label,
				dueAt: z.iso.datetime({ offset: true }),
				submissionInstructions: z.string().max(10000)
			})
		)
		.max(100),
	recap: z.string().max(10000),
	toDo: z.string().max(10000)
});
export type ModulePublication = z.infer<typeof modulePublicationSchema>;
