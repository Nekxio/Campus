import { passkey } from '@better-auth/passkey';
import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { and, eq, exists, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import type { Database } from '../db/index.js';
import { passkey as passkeyTable } from '../db/schema.js';

const otherPasskey = alias(passkeyTable, 'other_passkey');

export const campusPasskeys = (db: Database, options: Parameters<typeof passkey>[0]) => {
	const plugin = passkey(options);
	return {
		...plugin,
		endpoints: {
			...plugin.endpoints,
			deletePasskey: createAuthEndpoint(
				'/passkey/delete-passkey',
				{ method: 'POST', body: z.object({ id: z.string() }), use: [sessionMiddleware] },
				async (ctx) => {
					const teacherId = ctx.context.session.user.id;
					const ownership = and(eq(passkeyTable.id, ctx.body.id), eq(passkeyTable.userId, teacherId));
					const alternatives = db
						.select({ id: otherPasskey.id })
						.from(otherPasskey)
						.where(and(eq(otherPasskey.userId, teacherId), ne(otherPasskey.id, ctx.body.id)));
					const [removed] = await db
						.delete(passkeyTable)
						.where(and(ownership, exists(alternatives)))
						.returning({ id: passkeyTable.id });
					if (removed) return ctx.json({ status: true });
					const [remaining] = await db.select({ id: passkeyTable.id }).from(passkeyTable).where(ownership);
					if (!remaining) throw new APIError('NOT_FOUND', { message: 'Clé d’accès introuvable.' });
					throw new APIError('CONFLICT', { message: 'Ajoutez une autre clé d’accès avant de supprimer la dernière.' });
				}
			)
		}
	};
};
