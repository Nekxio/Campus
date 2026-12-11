import { env } from 'cloudflare:workers';
import { createHmac } from 'node:crypto';
import { BETTER_AUTH_SECRET, ORIGIN, TURSO_AUTH_TOKEN, TURSO_DATABASE_URL } from '$app/env/private';
import { isLoopbackHostname } from '../auth/config.js';
import { developmentDatabaseUrl } from '../db/targets.js';
import {
	quizEmailSchoolDomains,
	quizEmailSignupSecret,
	quizEmailWithdrawalSecret,
	type EmailBindings
} from './provider.js';

const bindings = env as EmailBindings;

const developmentWithdrawalSecret = (requestOrigin: string) => {
	if (
		!import.meta.env?.DEV ||
		TURSO_DATABASE_URL !== developmentDatabaseUrl ||
		!TURSO_AUTH_TOKEN ||
		BETTER_AUTH_SECRET.length < 32
	)
		return undefined;
	const origin = URL.parse(ORIGIN);
	if (origin?.origin !== requestOrigin || origin.protocol !== 'http:' || !isLoopbackHostname(origin.hostname))
		return undefined;
	return createHmac('sha256', BETTER_AUTH_SECRET)
		.update('campus/quiz-email/vite/' + origin.origin)
		.digest('hex');
};

export const signupSchoolDomain = () => quizEmailSchoolDomains(bindings)[0];
export const signupSecret = (origin: string) => developmentWithdrawalSecret(origin) ?? quizEmailSignupSecret(bindings);
export const optOutSecret = (origin: string) =>
	developmentWithdrawalSecret(origin) ?? quizEmailWithdrawalSecret(bindings);
