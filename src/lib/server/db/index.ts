import { createClient, type Client } from '@libsql/client/web';
import { drizzle } from 'drizzle-orm/libsql/web';
import * as schema from './schema.js';

export function createDatabase(client: Client) {
	return drizzle(client, { schema });
}

// Drizzle's libSQL adapter ignores transaction configuration and defaults to write mode.
export const withReadTransactions = (client: Client): Client =>
	new Proxy(client, {
		get: (target, key) => {
			if (key === 'transaction') return () => target.transaction('read');
			const member = Reflect.get(target, key, target);
			return typeof member === 'function' ? member.bind(target) : member;
		}
	});

export function validateTursoSettings(url: string, authToken: string) {
	const parsed = new URL(url);
	if (
		!['libsql:', 'https:'].includes(parsed.protocol) ||
		!parsed.hostname ||
		parsed.username ||
		parsed.password ||
		parsed.search ||
		parsed.hash ||
		(parsed.pathname !== '/' && parsed.pathname !== '') ||
		!authToken
	) {
		throw new Error('Configurer TURSO_DATABASE_URL et TURSO_AUTH_TOKEN.');
	}
}

export function createTursoClient(url: string, authToken: string) {
	validateTursoSettings(url, authToken);
	return createClient({ url, authToken });
}

export type Database = ReturnType<typeof createDatabase>;
