import { z } from 'zod';
import { idSchema } from './contracts.js';

export const gradePolicySchema = z.strictObject({
	pointsPerDay: z.number().min(0).max(20),
	limitDays: z.int().min(0).max(365),
	afterLimit: z.enum(['zero', 'cap'])
});
export const annualPolicyReceiptSchema = gradePolicySchema.extend({ revision: z.int().positive() });
export type GradePolicy = z.infer<typeof gradePolicySchema>;
export const defaultGradePolicy: GradePolicy = { pointsPerDay: 1, limitDays: 5, afterLimit: 'zero' };
export const annualPolicyWriteSchema = gradePolicySchema.extend({
	academicYear: z.string().regex(/^\d{4}-\d{4}$/),
	expectedRevision: z.int().nonnegative()
});
export const gradeDecisionSchema = z.strictObject({
	contextId: idSchema,
	action: z.enum(['finalize', 'reopen']),
	reviewToken: z.string().regex(/^[0-9a-f]{64}$/),
	requestId: z.uuid()
});
export const gradeDecisionReceiptSchema = z.strictObject({
	revision: z.int().positive(),
	finalizedAt: z.iso.datetime().nullable()
});
export type GradeDecisionReceipt = z.infer<typeof gradeDecisionReceiptSchema>;
export const gradePolicyLabel = (policy = defaultGradePolicy) =>
	`${policy.pointsPerDay.toLocaleString('fr-FR')} point${policy.pointsPerDay > 1 ? 's' : ''} par jour calendaire de Paris jusqu’à J+${policy.limitDays}. Au-delà, ${policy.afterLimit === 'zero' ? 'le projet vaut zéro' : 'la pénalité reste plafonnée'}. La note minimale est zéro.`;
export const projectPenalty = (days: number, rawMark: number, policy = defaultGradePolicy) =>
	days > policy.limitDays && policy.afterLimit === 'zero'
		? rawMark
		: Math.min(days, policy.limitDays) * policy.pointsPerDay;

export const applyProjectDelay = (rawMark: number, days: number, policy = defaultGradePolicy) => {
	const penalty = projectPenalty(days, rawMark, policy);
	return { mark: Math.max(0, rawMark - penalty), penalty };
};
