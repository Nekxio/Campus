import { recordTeacherActivity, teacherActivityGrantId } from './activity.js';
import { z } from 'zod';
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { and, eq } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import type { Client } from '@libsql/client/web';
import type { Auth } from '../auth.js';
import { batchTransaction, createDatabase, type Database } from '../db/index.js';
import { oauthConsent, oauthClient, oauthRefreshToken, oauthAccessToken } from '../db/schema.js';
import {
	defaultMcpScopes,
	isMcpScope,
	missingScopeDependencies,
	scopeDetails,
	type ConsentDecision,
	type RevokeConsent
} from '../../domain/remote-mcp.js';
import { stringArray } from './values.js';
import { loopbackRedirect } from './oauth.js';
import { consentPersistence, isPersistentGrant } from './grant.js';

const reviewedVersion = (consent: Pick<typeof oauthConsent.$inferSelect, 'updatedAt' | 'scopes' | 'grantReference'>) =>
	[consent.updatedAt.toISOString(), stringArray(consent.scopes).join(' '), consent.grantReference]
		.filter((part) => part !== null)
		.join(':');

export const invalidApplicationRequest =
	'Cette demande n’est plus valide. Relancez la connexion depuis l’application concernée.';

export async function readOAuthRequest(auth: Auth, client: Client, query: string, origin: string, teacherId?: string) {
	if (!query || query.length > 12000 || !(await verifyOAuthQueryParams(query, (await auth.$context).secret)))
		error(400, invalidApplicationRequest);
	const params = new URLSearchParams(query);
	for (const name of ['client_id', 'scope', 'resource', 'redirect_uri', 'code_challenge', 'code_challenge_method'])
		if (params.getAll(name).length !== 1) error(400, 'Demande de connexion invalide.');
	if (
		params.get('resource') !== origin + '/mcp' ||
		!loopbackRedirect(params.get('redirect_uri') ?? '') ||
		params.get('code_challenge_method') !== 'S256'
	)
		error(400, 'Demande de connexion invalide.');
	const requested = (params.get('scope') ?? '').split(' ');
	if (!requested.includes('modules:read') || !requested.every(isMcpScope)) error(400, 'Droits demandés invalides.');
	const [application] = await createDatabase(client)
		.select({
			clientId: oauthClient.clientId,
			name: oauthClient.name,
			disabled: oauthClient.disabled,
			redirectUris: oauthClient.redirectUris
		})
		.from(oauthClient)
		.where(eq(oauthClient.clientId, params.get('client_id')!));
	if (
		!application ||
		application.disabled ||
		!stringArray(application.redirectUris).some((uri) => {
			const expected = new URL(uri);
			const actual = new URL(params.get('redirect_uri')!);
			return expected.hostname === actual.hostname && expected.pathname === actual.pathname;
		})
	)
		error(400, invalidApplicationRequest);
	const [previous] = teacherId
		? await createDatabase(client)
				.select({ scopes: oauthConsent.scopes, grantReference: oauthConsent.grantReference })
				.from(oauthConsent)
				.where(and(eq(oauthConsent.userId, teacherId), eq(oauthConsent.clientId, application.clientId)))
		: [];
	const scopes = [...new Set(requested)];
	const selectedScopes = defaultMcpScopes(scopes, stringArray(previous?.scopes ?? []).filter(isMcpScope));
	return {
		clientId: application.clientId,
		name: application.name || 'Application sans nom',
		scopes,
		selectedScopes,
		persistent: selectedScopes.includes('offline_access') && isPersistentGrant(previous?.grantReference),
		oauthQuery: query
	};
}
export async function decideOAuth(
	auth: Auth,
	client: Client,
	origin: string,
	headers: Headers,
	command: ConsentDecision
) {
	const request = await readOAuthRequest(auth, client, command.oauthQuery, origin);
	const scopes = command.accept && command.allRequested ? request.scopes : command.scopes;
	if (!scopes.includes('modules:read') || !scopes.every((scope) => request.scopes.includes(scope)))
		error(422, 'Choisissez uniquement les droits demandés.');
	const missing = missingScopeDependencies(scopes);
	if (command.accept && missing.length)
		error(
			422,
			'Ajoutez les droits nécessaires : ' + missing.map((scope) => scopeDetails[scope].title).join(', ') + '.'
		);
	if (command.accept && command.persistent && !scopes.includes('offline_access'))
		error(422, 'Pour maintenir l’accès, autorisez le renouvellement de la connexion.');
	return consentPersistence.run(command.accept && command.persistent === true, () =>
		browserOAuth(auth, origin, headers, '/oauth2/consent', {
			accept: command.accept,
			scope: scopes.join(' '),
			oauth_query: command.oauthQuery
		})
	);
}
export const listApplications = (client: Client, teacherId: string) =>
	readApplications(createDatabase(client), teacherId);
export async function readApplications(db: Pick<Database, 'select'>, teacherId: string) {
	const rows = await db
		.select({
			id: oauthConsent.id,
			clientId: oauthConsent.clientId,
			name: oauthClient.name,
			scopes: oauthConsent.scopes,
			createdAt: oauthConsent.createdAt,
			updatedAt: oauthConsent.updatedAt,
			grantReference: oauthConsent.grantReference
		})
		.from(oauthConsent)
		.innerJoin(oauthClient, eq(oauthConsent.clientId, oauthClient.clientId))
		.where(eq(oauthConsent.userId, teacherId));
	return Promise.all(
		rows.map(async (row) => ({
			id: row.id,
			clientId: row.clientId,
			name: row.name || 'Application sans nom',
			scopes: stringArray(row.scopes).filter(isMcpScope),
			persistent: isPersistentGrant(row.grantReference),
			createdAt: row.createdAt.toISOString(),
			reviewedVersion: reviewedVersion(row),
			activityGrantId: await teacherActivityGrantId(row.id, row.grantReference)
		}))
	);
}
export const revokeApplication = (client: Client, teacherId: string, command: RevokeConsent) =>
	revokeApplicationInDatabase(createDatabase(client), teacherId, command);
export const revokeApplicationInDatabase = (
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	command: RevokeConsent
) =>
	db.transaction(async (tx) => {
		const [consent] = await tx
			.select()
			.from(oauthConsent)
			.where(and(eq(oauthConsent.id, command.id), eq(oauthConsent.userId, teacherId)));
		if (!consent) error(409, 'Cette autorisation a changé. Actualisez avant de décider.');
		if (reviewedVersion(consent) !== command.reviewedVersion)
			error(409, 'Cette autorisation a changé. Actualisez avant de décider.');
		const revoked = new Date();
		await batchTransaction(tx).batch([
			tx
				.update(oauthRefreshToken)
				.set({ revoked })
				.where(and(eq(oauthRefreshToken.clientId, consent.clientId), eq(oauthRefreshToken.userId, teacherId))),
			tx
				.update(oauthAccessToken)
				.set({ revoked })
				.where(and(eq(oauthAccessToken.clientId, consent.clientId), eq(oauthAccessToken.userId, teacherId))),
			tx.delete(oauthConsent).where(eq(oauthConsent.id, consent.id))
		]);
		await recordTeacherActivity(tx, 'revoke_teacher_application', { teacherId, now: revoked });
		return { revoked: true };
	});

export async function browserOAuth(
	auth: Auth,
	origin: string,
	headers: Headers,
	path: '/oauth2/consent' | '/oauth2/continue',
	body: { oauth_query: string; accept?: boolean; scope?: string }
) {
	const forwarded = new Headers({ cookie: headers.get('cookie') ?? '', origin });
	forwarded.set('Content-Type', 'application/json');
	forwarded.set('Accept', 'application/json');
	const response = await auth.handler(
		new Request(origin + '/api/auth' + path, {
			method: 'POST',
			headers: forwarded,
			body: JSON.stringify(path === '/oauth2/continue' ? { ...body, postLogin: true } : body)
		})
	);
	if (response.status >= 500) error(503, 'Connexion momentanément indisponible. Réessayez plus tard.');
	if (!response.ok) error(400, invalidApplicationRequest);
	const result = z
		.object({ url: z.string().min(1).max(16000), redirect: z.boolean().optional() })
		.parse(await response.json());
	const target = new URL(result.url, origin);
	const expected = new URL(new URLSearchParams(body.oauth_query).get('redirect_uri')!);
	const internal = target.origin === origin && ['/autoriser', '/connexion/application'].includes(target.pathname);
	const callback = target.origin === expected.origin && target.pathname === expected.pathname;
	if (target.username || target.password || target.hash || (!internal && !callback))
		error(400, 'Redirection de la demande refusée.');
	return { ...result, url: target.href };
}
