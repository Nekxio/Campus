import { AsyncLocalStorage } from 'node:async_hooks';
import { ORIGIN, BETTER_AUTH_SECRET, TURSO_DATABASE_URL, TURSO_AUTH_TOKEN } from '$app/env/private';
import { error, isHttpError } from '@sveltejs/kit';
import { createAuth, type Auth } from '../auth.js';
import { authOrigin, type AuthSettings } from './config.js';
import { createTursoClient, validateTursoSettings } from '../db/index.js';
import type { Client, InArgs, InStatement, TransactionMode } from '@libsql/client/web';
import { instrumentDatabaseClient } from '../db/timing.js';
import type { ServerTiming } from '../server-timing.js';
import { privateFailureReason } from './failure-reason.js';

type RuntimeSettings = AuthSettings & { TURSO_DATABASE_URL: string; TURSO_AUTH_TOKEN: string };

type AuthRequest = {
	client: Client | undefined;
	startup?: { failed: boolean };
};

const authRequest = new AsyncLocalStorage<AuthRequest>();
let initializedAuth: { settings: RuntimeSettings; auth: Auth } | undefined;

const runAuthQuery = <T>(query: (client: Client) => Promise<T>): Promise<T> => {
	const request = authRequest.getStore();
	if (!request?.client) throw new Error('Authentication requires an active database client.');
	const { client, startup } = request;
	if (!startup) return query(client);
	return (async () => {
		try {
			return await query(client);
		} catch (cause) {
			startup.failed = true;
			throw cause;
		}
	})();
};

// Better Auth retains this adapter for the isolate. Each query resolves its
// actual client in the calling request, and the outer scope owns its lifetime.
const authClient = {
	execute: (statement: InStatement, args?: InArgs) =>
		runAuthQuery((client) =>
			typeof statement === 'string' ? client.execute(statement, args) : client.execute(statement)
		),
	batch: (statements, mode) => runAuthQuery((client) => client.batch(statements, mode)),
	migrate: (statements) => runAuthQuery((client) => client.migrate(statements)),
	transaction: (mode?: TransactionMode) => runAuthQuery((client) => client.transaction(mode)),
	executeMultiple: (sql) => runAuthQuery((client) => client.executeMultiple(sql)),
	sync: () => runAuthQuery((client) => client.sync()),
	get closed() {
		return authRequest.getStore()?.client?.closed ?? true;
	},
	get protocol() {
		const client = authRequest.getStore()?.client;
		if (!client) throw new Error('Authentication requires an active database client.');
		return client.protocol;
	},
	close: () => {
		throw new Error('Authentication cannot close the request database client.');
	},
	reconnect: () => {
		throw new Error('Authentication cannot reconnect the request database client.');
	}
} satisfies Client;

const sameSettings = (left: RuntimeSettings, right: RuntimeSettings) =>
	left.ORIGIN === right.ORIGIN &&
	left.BETTER_AUTH_SECRET === right.BETTER_AUTH_SECRET &&
	left.TURSO_DATABASE_URL === right.TURSO_DATABASE_URL &&
	left.TURSO_AUTH_TOKEN === right.TURSO_AUTH_TOKEN;

const getInitializedAuth = async (settings: RuntimeSettings, request: AuthRequest) => {
	const previous = initializedAuth;
	if (previous && sameSettings(previous.settings, settings)) return previous.auth;

	// The provider can swallow a failed seed and schedule a retry. Keep that
	// instance local so concurrent requests cannot inherit its pending I/O.
	const startup = { failed: false };
	request.startup = startup;
	try {
		const auth = await createAuth(
			{ ORIGIN: settings.ORIGIN, BETTER_AUTH_SECRET: settings.BETTER_AUTH_SECRET },
			authClient
		);
		// A slower cold request must not replace a more recently initialized configuration.
		if (!startup.failed && initializedAuth === previous) initializedAuth = { settings, auth };
		return auth;
	} finally {
		request.startup = undefined;
	}
};

const reportPrivateFailure = (phase: 'configuration' | 'auth-initialization' | 'operation', cause: unknown) => {
	const reason = privateFailureReason(cause);
	console.error(
		JSON.stringify({
			event: 'campus.private.unavailable',
			phase,
			reason
		})
	);
	return reason;
};

const withConfiguredClient = async <T>(
	operation: (client: Client, origin: string, settings: RuntimeSettings) => Promise<T>,
	preserveOperationFailure = false
): Promise<T> => {
	let client: Client | undefined;
	let origin: string;
	let settings: RuntimeSettings;
	try {
		settings = { ORIGIN, BETTER_AUTH_SECRET, TURSO_DATABASE_URL, TURSO_AUTH_TOKEN };
		origin = authOrigin(settings);
		client = createTursoClient(settings.TURSO_DATABASE_URL, settings.TURSO_AUTH_TOKEN);
	} catch (cause) {
		client?.close();
		reportPrivateFailure('configuration', cause);
		error(503, 'La connexion privée doit être configurée.');
	}
	try {
		return await operation(client, origin, settings);
	} catch (cause) {
		if (isHttpError(cause)) throw cause;
		const reason = reportPrivateFailure('operation', cause);
		if (reason === 'QUIZ_SCHEMA_MISSING') error(503, 'L’espace quiz nécessite une mise à jour de la base de données.');
		if (preserveOperationFailure) throw cause;
		error(503, 'La connexion privée est temporairement indisponible.');
	} finally {
		client.close();
	}
};

export const withPrivateClient = <T>(operation: (client: Client, origin: string) => Promise<T>): Promise<T> =>
	withConfiguredClient((client, origin) => operation(client, origin));

const withRequestAuth = <T>(
	operation: (auth: Auth, client: Client, origin: string) => Promise<T>,
	timing?: ServerTiming,
	preserveOperationFailure = false
): Promise<T> =>
	withConfiguredClient((client, origin, settings) => {
		const request: AuthRequest = { client: instrumentDatabaseClient(client, timing) };
		return authRequest.run(request, async () => {
			try {
				let auth: Auth;
				try {
					auth = await getInitializedAuth(settings, request);
				} catch (cause) {
					reportPrivateFailure('auth-initialization', cause);
					error(503, 'La connexion privée doit être configurée.');
				}
				return await operation(auth, client, origin);
			} finally {
				request.client = undefined;
			}
		});
	}, preserveOperationFailure);

export const withAuth = <T>(
	operation: (auth: Auth, client: Client, origin: string) => Promise<T>,
	timing?: ServerTiming
): Promise<T> => withRequestAuth(operation, timing);

export const withAgentAuth = <T>(operation: (auth: Auth, client: Client, origin: string) => Promise<T>): Promise<T> =>
	withRequestAuth(operation, undefined, true);

export function authConfigurationReady() {
	try {
		authOrigin({ ORIGIN, BETTER_AUTH_SECRET });
		validateTursoSettings(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN);
		return true;
	} catch {
		return false;
	}
}
