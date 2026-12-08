import { stringArray } from './values.js';
import type { Client } from '@libsql/client/web';
import type { Auth } from '../auth.js';
import { error } from '@sveltejs/kit';
import { createDatabase } from '../db/index.js';
import { consumeRateLimit } from '../auth/rate-limit.js';
import { isMcpScope, type McpScope } from '../../domain/remote-mcp.js';
import { hasLiveSession, isPersistentGrant, readOAuthGrant } from './grant.js';
import { httpFailure, McpOperationError } from '../../mcp/failure.js';

export type McpPrincipal = {
	teacherId: string;
	clientId: string;
	scopes: McpScope[];
	grant: { consentId: string; reference: string | null; sessionId: string | null; expiresAt: number };
};
export async function authenticateMcp(
	auth: Auth,
	client: Client,
	origin: string,
	request: Request
): Promise<McpPrincipal> {
	const bearer = /^Bearer ([A-Za-z0-9_.-]{40,8000})$/.exec(request.headers.get('authorization') ?? '');
	if (!bearer || new URL(request.url).searchParams.has('access_token'))
		error(401, 'Connexion de l’application requise.');
	const { payload } = await auth.api.verifyJWT({
		body: { token: bearer[1], issuer: origin + '/api/auth' }
	});
	if (
		!payload ||
		payload.aud !== origin + '/mcp' ||
		typeof payload.sub !== 'string' ||
		typeof payload.client_id !== 'string' ||
		typeof payload.coursely_consent !== 'string' ||
		(payload.coursely_grant !== undefined && typeof payload.coursely_grant !== 'string') ||
		typeof payload.exp !== 'number' ||
		payload.exp * 1000 <= Date.now() ||
		typeof payload.scope !== 'string'
	)
		error(401, 'Jeton invalide ou expiré.');
	const bound = await readOAuthGrant(
		createDatabase(client),
		payload.sub,
		payload.client_id,
		typeof payload.sid === 'string' ? payload.sid : undefined
	);
	const scopes = payload.scope.split(' ');
	if (!scopes.every(isMcpScope)) error(401, 'Autorisation expirée ou révoquée.');
	if (
		!bound ||
		bound.id !== payload.coursely_consent ||
		bound.reference !== (payload.coursely_grant ?? null) ||
		!(isPersistentGrant(bound.reference) ? bound.activeRefresh : hasLiveSession(bound)) ||
		!scopes.every((scope) => stringArray(bound.scopes).includes(scope))
	)
		error(401, 'Autorisation expirée ou révoquée.');
	const limit = await consumeRateLimit(client, 'mcp:' + payload.sub + ':' + payload.client_id, {
		window: 60,
		max: 60
	});
	if (!limit.allowed) throw new McpOperationError(httpFailure(429, true, limit.retryAfter));
	return {
		teacherId: payload.sub,
		clientId: payload.client_id,
		scopes,
		grant: {
			consentId: bound.id,
			reference: bound.reference,
			sessionId: typeof payload.sid === 'string' ? payload.sid : null,
			expiresAt: payload.exp * 1000
		}
	};
}
