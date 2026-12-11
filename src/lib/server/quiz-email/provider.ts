import { z } from 'zod';
import { parseQuizEmailSchoolDomains } from '../../domain/quiz-email.js';
import { isLoopbackHostname } from '../auth/config.js';

export type EmailBindings = {
	QUIZ_EMAIL_ENABLED?: string;
	QUIZ_EMAIL_SIGNUP_ENABLED?: string;
	QUIZ_EMAIL_SCHOOL_DOMAINS?: string;
	RESEND_API_KEY?: string;
	QUIZ_EMAIL_FROM?: string;
	QUIZ_EMAIL_TEMPLATE_ID?: string;
	QUIZ_EMAIL_SENDER_ADDRESS?: string;
	RESEND_WEBHOOK_SECRET?: string;
	QUIZ_EMAIL_UNSUBSCRIBE_SECRET?: string;
	ORIGIN?: string;
};

export const quizEmailSchoolDomains = (env: EmailBindings | undefined) =>
	parseQuizEmailSchoolDomains(env?.QUIZ_EMAIL_SCHOOL_DOMAINS ?? process.env.QUIZ_EMAIL_SCHOOL_DOMAINS);

const localQuizEmailPreview = () => {
	if (
		!import.meta.env?.DEV ||
		process.env.QUIZ_EMAIL_LOCAL_PREVIEW !== 'true' ||
		!process.env.TURSO_DATABASE_URL?.startsWith('file:')
	)
		return false;
	const origin = URL.parse(process.env.ORIGIN ?? '');
	return origin?.protocol === 'http:' && isLoopbackHostname(origin.hostname);
};

export const emailEnabled = (env: EmailBindings | undefined) =>
	!import.meta.env?.DEV &&
	env?.QUIZ_EMAIL_ENABLED === 'true' &&
	Boolean(
		env.RESEND_API_KEY &&
		env.QUIZ_EMAIL_FROM &&
		env.QUIZ_EMAIL_TEMPLATE_ID?.trim() &&
		env.QUIZ_EMAIL_SENDER_ADDRESS &&
		env.RESEND_WEBHOOK_SECRET &&
		(env.QUIZ_EMAIL_UNSUBSCRIBE_SECRET?.length ?? 0) >= 32
	);

export const quizEmailWithdrawalSecret = (env: EmailBindings) =>
	env.QUIZ_EMAIL_UNSUBSCRIBE_SECRET ??
	(localQuizEmailPreview() ? process.env.QUIZ_EMAIL_UNSUBSCRIBE_SECRET : undefined);

export const quizEmailSignupSecret = (env: EmailBindings) => {
	if (env.QUIZ_EMAIL_SIGNUP_ENABLED !== 'true' && !emailEnabled(env) && !localQuizEmailPreview()) return undefined;
	const secret = quizEmailWithdrawalSecret(env);
	return secret && secret.length >= 32 ? secret : undefined;
};

const encoder = new TextEncoder();
const toHex = (value: Uint8Array) => Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('');
const hmacKey = (secret: Uint8Array<ArrayBuffer>, usage: 'sign' | 'verify') =>
	crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
const withdrawalMessage = (id: string) => encoder.encode('quiz-email-opt-out/' + id);

export const tokenSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const emailHash = async (value: string) =>
	toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
export const withdrawalToken = async (secret: string, id: string) => {
	const key = await hmacKey(encoder.encode(secret), 'sign');
	return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, withdrawalMessage(id))));
};
export const verifyWithdrawalToken = async (secret: string, id: string, token: string) => {
	if (!tokenSchema.safeParse(token).success) return false;
	const key = await hmacKey(encoder.encode(secret), 'verify');
	const signature = Uint8Array.from(token.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));
	return crypto.subtle.verify('HMAC', key, signature, withdrawalMessage(id));
};

type EmailResult =
	{ state: 'accepted'; id: string } | { state: 'retry'; delay: number } | { state: 'failed' } | { state: 'quota' };

export const quizEmailPayload = (
	env: EmailBindings,
	to: string,
	variables: {
		QUIZ_LINK: string;
		QUIZ_CODE: string;
		CAMPUS_WITHDRAWAL_LINK: string;
	}
) =>
	JSON.stringify({
		from: env.QUIZ_EMAIL_FROM,
		to: [to],
		template: {
			id: env.QUIZ_EMAIL_TEMPLATE_ID?.trim(),
			variables: { ...variables, SENDER_POSTAL_ADDRESS: env.QUIZ_EMAIL_SENDER_ADDRESS }
		}
	});

export const sendQuizEmail = async (env: EmailBindings, key: string, payload: string): Promise<EmailResult> => {
	if (!emailEnabled(env)) return { state: 'failed' };
	try {
		const response = await fetch('https://api.resend.com/emails', {
			method: 'POST',
			headers: {
				Authorization: 'Bearer ' + env.RESEND_API_KEY,
				'Content-Type': 'application/json',
				'Idempotency-Key': key
			},
			body: payload,
			signal: AbortSignal.timeout(8000)
		});
		const result = z
			.object({ id: z.string().optional(), name: z.string().optional() })
			.safeParse(await response.json().catch(() => null));
		if (response.ok && result.success && result.data.id) return { state: 'accepted', id: result.data.id };
		if (
			response.status === 429 &&
			result.success &&
			['daily_quota_exceeded', 'monthly_quota_exceeded'].includes(result.data.name ?? '')
		)
			return { state: 'quota' };
		if (
			response.status === 429 ||
			response.status >= 500 ||
			response.ok ||
			(response.status === 409 && result.success && result.data.name === 'concurrent_idempotent_requests')
		)
			return {
				state: 'retry',
				delay: Math.max(2, Math.min(60, Number(response.headers.get('retry-after')) || 5))
			};
		return { state: 'failed' };
	} catch {
		return { state: 'retry', delay: 5 };
	}
};

const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
export const verifyResendEvent = async (headers: Headers, body: string, secret: string, now = Date.now()) => {
	const id = headers.get('svix-id');
	const timestamp = headers.get('svix-timestamp');
	const signatures = headers.get('svix-signature');
	if (
		!id ||
		!timestamp ||
		!/^\d+$/.test(timestamp) ||
		!signatures ||
		Math.abs(now / 1000 - Number(timestamp)) > 300 ||
		!secret.startsWith('whsec_')
	)
		return false;
	try {
		const key = await hmacKey(fromBase64(secret.slice(6)), 'verify');
		const message = encoder.encode(`${id}.${timestamp}.${body}`);
		for (const signature of signatures.split(' ')) {
			const [version, value] = signature.split(',');
			if (
				version === 'v1' &&
				value &&
				/^[A-Za-z0-9+/]{43}=?$/.test(value) &&
				(await crypto.subtle.verify('HMAC', key, fromBase64(value), message))
			)
				return true;
		}
		return false;
	} catch {
		return false;
	}
};
