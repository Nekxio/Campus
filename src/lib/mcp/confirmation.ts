import { z } from 'zod';

export const approvalChallengeIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const approvalChoices = ['Oui', 'Non', 'Autre'] as const;
export const approvalConfirmationSchema = z.strictObject({
	challenge: approvalChallengeIdSchema,
	answer: z
		.preprocess(
			(value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
			z.enum(['oui', 'non', 'autre'])
		)
		.describe('Relay only the written choice given by the teacher after showing the exact question. Autre cancels.')
});
export type ApprovalConfirmation = z.output<typeof approvalConfirmationSchema>;

export const approvalChallengeSchema = z.strictObject({
	kind: z.literal('approval_required'),
	challenge: approvalChallengeIdSchema,
	expiresAt: z.iso.datetime(),
	question: z.string(),
	items: z
		.array(z.strictObject({ kind: z.string(), id: z.string(), name: z.string(), consequence: z.string() }))
		.min(1),
	choices: z.tuple([z.literal('Oui'), z.literal('Non'), z.literal('Autre')])
});
export type ApprovalChallenge = z.output<typeof approvalChallengeSchema>;
export const approvalHeaders = {
	challenge: 'Campus-Approval-Challenge',
	answer: 'Campus-Approval-Answer',
	invocation: 'Campus-Approval-Invocation'
} as const;

export const approvalMessages = {
	APPROVAL_REQUIRED: 'Un accord écrit est nécessaire.',
	APPROVAL_INVALID:
		'La confirmation a expiré ou ne correspond plus à la demande. Relisez la demande avant de confirmer.',
	APPROVAL_CANCELLED: 'L’opération a été annulée.',
	APPROVAL_RESPONSE_TOO_LARGE:
		'La revue complète dépasse la taille autorisée. Réduisez le périmètre et relisez la demande.'
} as const;
export const approvalErrorCodeSchema = z.enum(Object.keys(approvalMessages) as (keyof typeof approvalMessages)[]);
export class ApprovalError extends Error {
	constructor(
		readonly code: keyof typeof approvalMessages,
		readonly review?: ApprovalChallenge
	) {
		super(approvalMessages[code]);
	}
}

export const approvalForm = (review: ApprovalChallenge) => ({
	mode: 'form' as const,
	message: review.question,
	requestedSchema: {
		type: 'object' as const,
		properties: { answer: { type: 'string' as const, title: 'Votre décision', enum: [...approvalChoices] } },
		required: ['answer']
	}
});

export const confirmationFromForm = (challenge: string, value: unknown): ApprovalConfirmation => {
	const result = z
		.strictObject({
			action: z.enum(['accept', 'decline', 'cancel']),
			content: z.strictObject({ answer: z.enum(approvalChoices) }).optional(),
			_meta: z.record(z.string(), z.unknown()).optional()
		})
		.safeParse(value);
	return {
		challenge,
		answer: result.success && result.data.action === 'accept' && result.data.content?.answer === 'Oui' ? 'oui' : 'non'
	};
};

export const approvalToolResult = ({ code, message, review }: ApprovalError) => ({
	isError: true as const,
	content: [
		{
			type: 'text' as const,
			text: review
				? `${review.question}\n\nPrésentez cette question à l’enseignant et attendez son choix écrit. Oui / Non / Autre. Rappelez le même outil avec les mêmes arguments et confirmation.answer. Autre annule cette demande.\nconfirmation.challenge=${review.challenge}`
				: message
		}
	],
	structuredContent: { error: { code }, ...(review ? { review } : {}) }
});
