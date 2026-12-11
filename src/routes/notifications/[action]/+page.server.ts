import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import { idSchema } from '#lib/domain/contracts.js';
import { emailAddress } from '#lib/domain/quiz-email.js';
import { consumeRateLimit } from '#lib/server/auth/rate-limit.js';
import { withPrivateClient } from '#lib/server/auth/runtime.js';
import { createDatabase } from '#lib/server/db/index.js';
import { requestQuizEmailConsent, withdrawQuizEmailConsent } from '#lib/server/quiz-email/consent.js';
import { tokenSchema } from '#lib/server/quiz-email/provider.js';
import { optOutSecret, signupSchoolDomain, signupSecret } from '#lib/server/quiz-email/signup-config.js';
import type { Actions, PageServerLoad } from './$types';

const actionSchema = z.enum(['subscribe', 'unsubscribe']);
const readAction = (value: string) => {
	const checked = actionSchema.safeParse(value);
	if (!checked.success) error(404, 'Page indisponible.');
	return checked.data;
};

export const load: PageServerLoad = ({ params }) => ({ action: readAction(params.action) });

export const actions = {
	default: async ({ params, request, url, getClientAddress }) => {
		const action = readAction(params.action);
		const data = await request.formData();
		const withdrawalSecret = action === 'subscribe' ? signupSecret(url.origin) : optOutSecret(url.origin);
		if (action === 'subscribe' && !withdrawalSecret)
			return fail(503, { message: 'Les inscriptions aux notifications par e-mail sont actuellement fermées.' });
		return withPrivateClient(async (client) => {
			const limit = await consumeRateLimit(client, 'quiz-email/' + action + '/' + getClientAddress(), {
				window: 60,
				max: 100
			});
			if (!limit.allowed) return fail(429, { message: 'Patientez une minute avant de réessayer.' });
			const db = createDatabase(client);
			if (action === 'subscribe') {
				const classId = idSchema.safeParse(data.get('classId'));
				if (!classId.success)
					return fail(422, { message: 'Ouvrez le formulaire dans le pied de page de votre classe.' });
				const email = emailAddress.safeParse(data.get('email'));
				if (!email.success || data.get('consent') !== 'on')
					return fail(422, { message: 'Saisissez une adresse e-mail valide et cochez la case pour continuer.' });
				const withdrawal = await requestQuizEmailConsent(
					db,
					email.data,
					classId.data,
					signupSchoolDomain(),
					withdrawalSecret!
				);
				return { message: 'Votre formulaire a été reçu.', success: true, withdrawal };
			}
			const token = tokenSchema.safeParse(data.get('token'));
			const id = idSchema.safeParse(data.get('id'));
			if (!token.success || !id.success || !withdrawalSecret)
				return fail(422, { message: 'Ce lien de désinscription est invalide.' });
			if (!(await withdrawQuizEmailConsent(db, withdrawalSecret, id.data, token.data)))
				return fail(422, { message: 'Ce lien de désinscription est invalide.' });
			return { success: true, message: 'Votre désinscription est enregistrée.' };
		});
	}
} satisfies Actions;
