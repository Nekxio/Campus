import { and, eq, exists, gt, isNull, ne, or, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { oauthClient, oauthConsent, oauthRefreshToken, passkey, session, user } from '../db/schema.js';

export const isPersistentGrant = (reference: unknown) =>
	typeof reference === 'string' && reference.startsWith('persistent:');

export const readOAuthGrant = async (
	db: Pick<Database, 'select'>,
	teacherId: string,
	clientId: string,
	sessionId?: string | null
) => {
	const now = new Date();
	const [grant] = await db
		.select({
			id: oauthConsent.id,
			scopes: oauthConsent.scopes,
			reference: oauthConsent.grantReference,
			sessionExpiresAt: session.expiresAt,
			activeRefresh: sql<boolean>`${exists(
				db
					.select({ id: oauthRefreshToken.id })
					.from(oauthRefreshToken)
					.where(
						and(
							eq(oauthRefreshToken.referenceId, oauthConsent.grantReference),
							eq(oauthRefreshToken.userId, teacherId),
							eq(oauthRefreshToken.clientId, clientId),
							isNull(oauthRefreshToken.revoked),
							gt(oauthRefreshToken.expiresAt, now)
						)
					)
			)}`.mapWith(Boolean)
		})
		.from(oauthConsent)
		.innerJoin(user, eq(user.id, oauthConsent.userId))
		.innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
		.leftJoin(session, and(eq(session.id, sessionId ?? ''), eq(session.userId, user.id)))
		.where(
			and(
				eq(oauthConsent.clientId, clientId),
				eq(user.id, teacherId),
				eq(user.role, 'teacher'),
				or(isNull(oauthClient.disabled), ne(oauthClient.disabled, true)),
				exists(db.select({ id: passkey.id }).from(passkey).where(eq(passkey.userId, user.id)))
			)
		);
	return grant;
};

export const hasLiveSession = (grant: { sessionExpiresAt: Date | null }) =>
	grant.sessionExpiresAt !== null && grant.sessionExpiresAt.getTime() > Date.now();
