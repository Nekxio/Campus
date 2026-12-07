import { stringArray } from './values.js';
import type { Client } from '@libsql/client/web';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError } from 'better-auth/api';
import { mcp } from '@better-auth/mcp';
import { extendOAuthProvider } from '@better-auth/oauth-provider';
import { createDatabase } from '../db/index.js';
import { mcpScopes } from '../../domain/remote-mcp.js';
import { isLoopbackHostname } from '../auth/config.js';
import { hasLiveSession, isPersistentGrant, readOAuthGrant } from './grant.js';

export const nativeOAuthPaths = new Set(['/oauth2/token', '/oauth2/register', '/oauth2/revoke', '/oauth2/introspect']);

export const mcpConnection = (origin: string) => {
	const { hostname } = new URL(origin);
	const name = isLoopbackHostname(hostname)
		? 'campus-local'
		: hostname.startsWith('campus-preview.')
			? 'campus-preview'
			: 'campus-mds';
	return { name, url: origin + '/mcp' };
};

export function loopbackRedirect(value: string) {
	try {
		const url = new URL(value);
		return (
			url.protocol === 'http:' &&
			isLoopbackHostname(url.hostname) &&
			!url.username &&
			!url.password &&
			!url.hash &&
			!url.search &&
			/^\/callback(?:\/[A-Za-z0-9_-]{1,128})?$/.test(url.pathname)
		);
	} catch {
		return false;
	}
}
export function remoteOAuth(origin: string) {
	return mcp({
		resource: origin + '/mcp',
		loginPage: '/connexion/application',
		consentPage: '/autoriser',
		scopes: [...mcpScopes],
		advertisedMetadata: { scopes_supported: [...mcpScopes] },
		grantTypes: ['authorization_code', 'refresh_token'],
		accessTokenExpiresIn: 600,
		refreshTokenExpiresIn: 8 * 60 * 60,
		codeExpiresIn: 120,
		refreshTokenReuseInterval: 0,
		storeTokens: 'hashed',
		storeClientSecret: 'hashed',
		allowDynamicClientRegistration: true,
		allowUnauthenticatedClientRegistration: true,
		// Registration describes what this public client may request. Only the
		// signed authorization request and teacher consent can grant those rights.
		clientRegistrationDefaultScopes: [...mcpScopes],
		clientRegistrationAllowedScopes: [...mcpScopes],
		clientPrivileges: () => false,
		validateRedirectUri: (uri, registered, valid) =>
			valid &&
			loopbackRedirect(uri) &&
			registered.some((r) => {
				if (!loopbackRedirect(r)) return false;
				const actual = new URL(uri);
				const expected = new URL(r);
				return actual.hostname === expected.hostname && actual.pathname === expected.pathname;
			})
	});
}

export function teachingOAuthClaims(client: Client): BetterAuthPlugin {
	return {
		id: 'coursely-teaching-oauth',
		init(ctx) {
			extendOAuthProvider(ctx, {
				claims: {
					accessToken: async ({ user, client: application, scopes, sessionId, referenceId }) => {
						if (!user || user.role !== 'teacher')
							throw new APIError('FORBIDDEN', { message: 'Une session enseignant est requise.' });
						const consent = await readOAuthGrant(createDatabase(client), user.id, application.clientId, sessionId);
						if (
							!consent ||
							consent.reference !== (referenceId ?? null) ||
							(!isPersistentGrant(consent.reference) && !hasLiveSession(consent)) ||
							!scopes.every((s) => stringArray(consent.scopes).includes(s))
						)
							throw new APIError('FORBIDDEN', { message: 'Autorisation expirée ou révoquée.' });
						return {
							coursely_consent: consent.id,
							...(consent.reference ? { coursely_grant: consent.reference } : {})
						};
					}
				}
			});
		}
	};
}
