import { z } from 'zod';

export const emailAddress = z.string().trim().toLowerCase().pipe(z.email().max(254));
const schoolDomains = z.array(z.hostname().refine((value) => value.includes('.'))).min(1);

export const parseQuizEmailSchoolDomains = (value: string | undefined) =>
	schoolDomains.safeParse(
		value
			?.toLowerCase()
			.split(',')
			.map((domain) => domain.trim())
	).data ?? [];

export const quizEmailMatchLocalPart = (email: string, domain: string | undefined) => {
	const address = emailAddress.safeParse(email);
	if (!address.success) return undefined;
	const [localPart, emailDomain] = address.data.split('@');
	return emailDomain === domain && /^[a-z]+\.[a-z]+$/.test(localPart) ? localPart : undefined;
};

export const matchQuizEmailStudent = <T extends { name: string }>(
	roster: readonly T[],
	email: string,
	domain: string | undefined
): T | undefined => {
	const localPart = quizEmailMatchLocalPart(email, domain);
	if (!localPart) return;
	const matches = roster.flatMap((student) => {
		const words = student.name.trim().split(/\s+/);
		const uppercase = (word: string) => word === word.toUpperCase() && word !== word.toLowerCase();
		const firstUppercase = words.findIndex(uppercase);
		// shortcut: the roster stores one name, so multiword names need the school's uppercase surname convention.
		const familyStart =
			words.length === 2
				? 1
				: firstUppercase > 0 && words.slice(firstUppercase).every(uppercase)
					? firstUppercase
					: null;
		const normalized = words.map((word) =>
			word.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/['’-]/g, '')
		);
		const split = normalized.findIndex(
			(_, split) =>
				split > 0 &&
				(familyStart === null || split === familyStart) &&
				normalized.slice(0, split).join('') + '.' + normalized.slice(split).join('') === localPart
		);
		return split > 0 ? [{ student, certain: split === familyStart }] : [];
	});
	const [match] = matches;
	return matches.length === 1 && match.certain ? match.student : undefined;
};

export const quizEmailError = z.object({ message: z.string() });
export const quizEmailDeliveryState = z.enum([
	'pending',
	'accepted',
	'sent',
	'delivered',
	'failed',
	'quota',
	'bounced',
	'complained',
	'suppressed'
]);
export const quizEmailRoomSchema = z.object({
	enabled: z.boolean(),
	participants: z.array(
		z.object({
			id: z.uuid(),
			name: z.string(),
			homonym: z.boolean(),
			joined: z.boolean(),
			email: emailAddress,
			suppressed: z.boolean(),
			consentId: z.uuid()
		})
	),
	deliveries: z.array(z.object({ studentId: z.uuid(), state: quizEmailDeliveryState })),
	alert: z.boolean().optional()
});
export const quizEmailInvitationSelection = z.strictObject({ studentId: z.uuid(), consentId: z.uuid() });
export type QuizEmailInvitationSelection = z.infer<typeof quizEmailInvitationSelection>;
export const quizEmailProofSchema = z.array(
	z.object({
		studentId: z.uuid(),
		email: emailAddress,
		requestedAt: z.number(),
		expiresAt: z.number(),
		version: z.string(),
		withdrawnAt: z.number().nullable()
	})
);

export const consentVersion = 'quiz-email-v2';
export const quizEmailPrivacyVersion = 'quiz-email-privacy-v5';
export { automaticConsentNotice, consentText } from './quiz-email-notice.js';
export const consentStatus = (
	value: { withdrawnAt: number | null; expiresAt: number; version: string } | null,
	now: number
) => {
	if (!value) return 'none';
	if (value.withdrawnAt !== null) return 'unsubscribed';
	if (value.version !== consentVersion || value.expiresAt <= now) return 'none';
	return 'confirmed';
};

export const consentLabels = {
	none: 'Sans accord',
	confirmed: 'Accord enregistré',
	unsubscribed: 'Accord retiré'
} as const;
