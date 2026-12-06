import { AsyncLocalStorage } from 'node:async_hooks';
import type { DBAdapter } from 'better-auth/adapters';
import { APIError } from 'better-auth/api';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/index.js';
import { oauthAccessToken, oauthConsent, oauthRefreshToken } from '../db/schema.js';
import { hasLiveSession, isPersistentGrant, readOAuthGrant } from './grant-state.js';

export { hasLiveSession, isPersistentGrant, readOAuthGrant };

export const consentPersistence = new AsyncLocalStorage<boolean>();

const clearOAuthTokens = async (db: Database, teacherId: string, clientId: string) => {
	await db
		.delete(oauthAccessToken)
		.where(and(eq(oauthAccessToken.clientId, clientId), eq(oauthAccessToken.userId, teacherId)));
	await db
		.delete(oauthRefreshToken)
		.where(and(eq(oauthRefreshToken.clientId, clientId), eq(oauthRefreshToken.userId, teacherId)));
};

const authorizationCode = z.looseObject({
	type: z.literal('authorization_code'),
	query: z.looseObject({ client_id: z.string() }),
	userId: z.string(),
	sessionId: z.string()
});

export const bindOAuthCode = async (db: Database, value: string) => {
	const code = authorizationCode.safeParse(JSON.parse(value));
	if (!code.success) throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Demande OAuth invalide.' });
	const { userId, sessionId, query } = code.data;
	const grant = await readOAuthGrant(db, userId, query.client_id, sessionId);
	if (!grant || !hasLiveSession(grant))
		throw new APIError('FORBIDDEN', { message: 'Une session enseignant est requise.' });
	const explicitPersistence = consentPersistence.getStore();
	let reference = grant.reference;
	if (explicitPersistence !== undefined) {
		reference = (explicitPersistence ? 'persistent:' : 'session:') + crypto.randomUUID();
		// A new agreement replaces the old token family even when the scope list is unchanged.
		await clearOAuthTokens(db, userId, query.client_id);
		await db.update(oauthConsent).set({ grantReference: reference }).where(eq(oauthConsent.id, grant.id));
	}
	return JSON.stringify({ ...code.data, referenceId: reference ?? undefined });
};

// The provider's refresh table requires an expiry. Persistent grants carry no
// scheduled application expiry and still use the provider's rotation and reuse checks.
const persistentRefreshExpiry = new Date('9999-12-31T23:59:59.999Z');

export const withPersistentRefresh = (adapter: DBAdapter): DBAdapter => ({
	...adapter,
	async create(query) {
		if (query.model !== 'oauthRefreshToken' || !isPersistentGrant(query.data.referenceId)) return adapter.create(query);
		const scopes = Array.isArray(query.data.scopes) ? query.data.scopes : [];
		return adapter.create({
			...query,
			data: { ...query.data, expiresAt: persistentRefreshExpiry, scopes: [...new Set([...scopes, 'offline_access'])] }
		});
	}
});
