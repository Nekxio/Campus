import { z } from 'zod';
import { assessmentStatusSchema, idSchema, revisionSchema, type AssessmentStatus } from './contracts.js';
import { correctionWriteSchema, rubricAssessmentSchema } from './grading.js';

const baseline = z.int().nonnegative();
const uniqueIds = (ids: string[]) => new Set(ids).size === ids.length;
export const oralRefreshSchema = z.strictObject({ studentIds: z.array(idSchema).max(200).refine(uniqueIds) });

export const oralSlotSchema = z
	.strictObject({
		id: idSchema,
		kind: z.enum(['passage', 'break']),
		studentIds: z.array(idSchema).max(200).refine(uniqueIds, 'Sélectionnez chaque étudiant une seule fois.'),
		durationMinutes: z
			.int({ error: 'Saisissez un nombre entier de minutes.' })
			.min(1, 'Prévoyez au moins une minute.')
			.max(1440, 'La durée maximale est de 1 440 minutes.'),
		postponed: z.boolean()
	})
	.superRefine((slot, ctx) => {
		if (slot.kind === 'passage' && !slot.studentIds.length)
			ctx.addIssue({
				code: 'custom',
				path: ['studentIds'],
				message: 'Choisissez au moins un étudiant pour ce passage.'
			});
		if (slot.kind === 'break' && (slot.studentIds.length || slot.postponed))
			ctx.addIssue({ code: 'custom', message: 'Une pause est un créneau sans étudiant.' });
	});
export const oralSessionSchema = z.strictObject({
	id: idSchema,
	startsAt: z.iso.datetime({ offset: true }),
	slots: z.array(oralSlotSchema).max(250)
});
export const oralScheduleCommandSchema = z
	.strictObject({
		requestId: idSchema,
		expectedRevision: baseline,
		contextRevision: revisionSchema,
		sessions: z.array(oralSessionSchema).max(100)
	})
	.superRefine(({ sessions }, ctx) => {
		if (!uniqueIds(sessions.map((s) => s.id)) || !uniqueIds(sessions.flatMap((s) => s.slots.map((slot) => slot.id))))
			ctx.addIssue({
				code: 'custom',
				path: ['sessions'],
				message: 'Chaque séance et chaque créneau doivent être uniques.'
			});
	});
const oralGradeStudentSchema = z.strictObject({
	studentId: idSchema,
	expectedRevision: baseline,
	status: assessmentStatusSchema,
	scores: correctionWriteSchema.shape.scores,
	reviewed: z.literal(true).optional(),
	observation: z.string().max(10000).optional()
});
export const oralGradeCommandSchema = z.strictObject({
	requestId: idSchema,
	contextRevision: revisionSchema,
	rubricRevision: revisionSchema,
	students: z
		.array(oralGradeStudentSchema)
		.min(1)
		.max(200)
		.refine((rows) => uniqueIds(rows.map((row) => row.studentId)), 'Chaque étudiant doit apparaître une seule fois.')
});
export const oralGradeReceiptSchema = z.strictObject({
	requestId: idSchema,
	graded: baseline,
	drafts: baseline,
	absent: baseline,
	updated: baseline
});
export const oralSaveOutcome = (
	status: AssessmentStatus,
	previous?: { status: AssessmentStatus; needsReview: boolean }
) => {
	if (status === 'to_evaluate') return 'drafts';
	if (status === 'graded') return previous?.status === 'graded' && !previous.needsReview ? 'updated' : 'graded';
	return previous?.status === status ? 'updated' : 'absent';
};
export const oralScheduleReceiptSchema = z.strictObject({ requestId: idSchema, revision: revisionSchema });
export type OralGradeReceipt = z.infer<typeof oralGradeReceiptSchema>;
export type OralScheduleReceipt = z.infer<typeof oralScheduleReceiptSchema>;
export type OralGradeCommand = z.infer<typeof oralGradeCommandSchema>;
export type OralScheduleCommand = z.infer<typeof oralScheduleCommandSchema>;
export type OralSession = z.infer<typeof oralSessionSchema>;
export type OralSlot = z.infer<typeof oralSlotSchema>;
const rosterEntry = z.strictObject({ id: idSchema, name: z.string() });
const titledEntry = z.strictObject({ id: idSchema, title: z.string() });
const oralStudentSchema = rosterEntry.extend({
	revision: baseline,
	status: assessmentStatusSchema,
	scores: correctionWriteSchema.shape.scores,
	observation: z.string(),
	needsReview: z.boolean()
});
export const oralWorkspaceDataSchema = z.strictObject({
	finalizedAt: z.iso.datetime().optional(),
	contextId: idSchema,
	contextRevision: revisionSchema,
	rubricRevision: revisionSchema,
	module: titledEntry,
	classId: idSchema,
	className: z.string(),
	academicYear: z.string(),
	assessment: rubricAssessmentSchema.extend({
		kind: z.literal('oral'),
		groups: z.array(rubricAssessmentSchema.shape.groups.element),
		lines: z.array(rubricAssessmentSchema.shape.lines.element)
	}),
	orals: z.array(titledEntry),
	roster: z.array(rosterEntry),
	participants: z.array(oralStudentSchema),
	schedule: z.strictObject({ revision: baseline, sessions: z.array(oralSessionSchema) })
});
export type OralStudent = z.infer<typeof oralStudentSchema>;
export type OralWorkspaceData = z.infer<typeof oralWorkspaceDataSchema>;
