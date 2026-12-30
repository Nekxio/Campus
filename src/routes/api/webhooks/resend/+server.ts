import { env } from 'cloudflare:workers';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { withPrivateClient } from '#lib/server/auth/runtime.js';
import { batchTransaction, createDatabase } from '#lib/server/db/index.js';
import {
	quizEmailContacts as contacts,
	quizEmailConsents as consents,
	quizEmailDeliveries as deliveries
} from '#lib/server/db/schema.js';
import { verifyResendEvent, type EmailBindings } from '#lib/server/quiz-email/provider.js';
import type { RequestHandler } from './$types';

const bindings = env as EmailBindings;
const webhook = z.object({
	type: z.string(),
	data: z.object({ email_id: z.string().max(100), bounce: z.object({ type: z.string() }).optional() })
});

export const POST: RequestHandler = async ({ request }) => {
	const secret = bindings.RESEND_WEBHOOK_SECRET;
	if (!secret) return new Response(null, { status: 404 });
	const body = await request.text();
	if (body.length > 32768 || !(await verifyResendEvent(request.headers, body, secret)))
		return new Response(null, { status: 401 });
	let data: z.infer<typeof webhook>;
	try {
		data = webhook.parse(JSON.parse(body));
	} catch {
		return new Response(null, { status: 400 });
	}
	const id = data.data.email_id;
	const state =
		data.type === 'email.complained'
			? 'complained'
			: data.type === 'email.bounced'
				? 'bounced'
				: data.type === 'email.suppressed'
					? 'suppressed'
					: null;
	const suppress =
		state === 'complained' ||
		state === 'suppressed' ||
		(state === 'bounced' && data.data.bounce?.type.toLowerCase() === 'permanent');
	if (state || data.type === 'email.delivered' || data.type === 'email.sent') {
		const matched = await withPrivateClient((client) =>
			createDatabase(client).transaction(async (db) => {
				const [[proof], [sent]] = await batchTransaction(db).batch([
					db.select({ email: consents.email }).from(consents).where(eq(consents.providerId, id)),
					db
						.select({ email: consents.email, state: deliveries.state })
						.from(deliveries)
						.innerJoin(consents, eq(deliveries.consentId, consents.id))
						.where(eq(deliveries.providerId, id))
				]);
				const address = (proof ?? sent)?.email;
				if (!address) return false;
				if (suppress) {
					const now = Date.now();
					await db
						.update(consents)
						.set({ suppressedAt: now })
						.where(and(eq(consents.email, address), isNull(consents.suppressedAt)));
					await db
						.update(contacts)
						.set({ suppressedAt: now })
						.where(and(eq(contacts.email, address), isNull(contacts.suppressedAt)));
				}
				if (sent && state && sent.state !== 'complained' && sent.state !== state) {
					await db.update(deliveries).set({ state }).where(eq(deliveries.providerId, id));
				} else if ((sent?.state === 'accepted' || sent?.state === 'sent') && data.type === 'email.delivered') {
					await db.update(deliveries).set({ state: 'delivered' }).where(eq(deliveries.providerId, id));
				} else if (sent?.state === 'accepted' && data.type === 'email.sent') {
					await db.update(deliveries).set({ state: 'sent' }).where(eq(deliveries.providerId, id));
				}
				return true;
			})
		);
		// Resend can notify before its API response has been stored.
		if (!matched) return new Response(null, { status: 503 });
	}
	return new Response(null, { status: 204 });
};
