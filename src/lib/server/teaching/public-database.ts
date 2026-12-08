import { TURSO_DATABASE_URL, TURSO_AUTH_TOKEN } from '$app/env/private';
import { error, isHttpError } from '@sveltejs/kit';
import { createDatabase, createTursoClient, withReadTransactions, type Database } from '../db/index.js';
import { measureServerTiming, type ServerTiming } from '../server-timing.js';
import { instrumentDatabaseClient } from '../db/timing.js';

// This reader needs no teacher session or Better Auth configuration.
export const withPublicDatabase = <T>(
	operation: (db: Pick<Database, 'select' | 'transaction'>) => Promise<T>,
	timing?: ServerTiming
): Promise<T> =>
	measureServerTiming(timing, 'data', async () => {
		let client: ReturnType<typeof createTursoClient>;
		try {
			client = createTursoClient(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN);
		} catch {
			error(503, 'Les pages de cours sont temporairement indisponibles.');
		}
		try {
			return await operation(createDatabase(withReadTransactions(instrumentDatabaseClient(client, timing))));
		} catch (cause) {
			if (isHttpError(cause)) throw cause;
			error(503, 'Les pages de cours sont temporairement indisponibles.');
		} finally {
			client.close();
		}
	});
