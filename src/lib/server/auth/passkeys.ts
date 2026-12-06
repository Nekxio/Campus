import { recordTeacherActivity } from '../mcp/activity.js';
import { passkey } from '@better-auth/passkey';
import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { error, isHttpError } from '@sveltejs/kit';
import { and, asc, eq, exists, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import { importFingerprint } from '../../domain/module-import.js';
import type { Database } from '../db/index.js';
import { passkey as passkeyTable } from '../db/schema.js';

const otherPasskey = alias(passkeyTable, 'other_passkey');

const ownedPasskey = (teacherId: string, id: string) =>
	and(eq(passkeyTable.id, id), eq(passkeyTable.userId, teacherId));

export const listTeacherPasskeys = async (db: Pick<Database, 'select'>, teacherId: string) => {
	const rows = await db
		.select({ id: passkeyTable.id, name: passkeyTable.name, createdAt: passkeyTable.createdAt })
		.from(passkeyTable)
		.where(eq(passkeyTable.userId, teacherId))
		.orderBy(asc(passkeyTable.createdAt), asc(passkeyTable.id));
	return Promise.all(
		rows.map(async ({ id, name, createdAt }) => ({
			id,
			name: name || 'Clé d’accès sans nom',
			createdAt: createdAt?.toISOString() ?? null,
			reviewedVersion: await importFingerprint({ id, name, createdAt: createdAt?.toISOString() ?? null })
		}))
	);
};

export type ReviewedPasskey = { id: string; reviewedVersion: string };

export const reviewPasskeyDeletion = async (
	db: Pick<Database, 'select'>,
	teacherId: string,
	command: ReviewedPasskey
) => {
	const credentials = await listTeacherPasskeys(db, teacherId);
	const target = credentials.find(({ id }) => id === command.id);
	if (!target || target.reviewedVersion !== command.reviewedVersion)
		error(409, 'Cette clé d’accès a changé. Relisez la liste avant de décider.');
	if (credentials.length < 2) error(409, 'Ajoutez une autre clé d’accès avant de supprimer la dernière.');
	return target;
};

const deleteIfAnotherRemains = async (
	db: Pick<Database, 'select' | 'delete' | 'insert'>,
	teacherId: string,
	id: string
) => {
	const ownership = ownedPasskey(teacherId, id);
	const alternatives = db
		.select({ id: otherPasskey.id })
		.from(otherPasskey)
		.where(and(eq(otherPasskey.userId, teacherId), ne(otherPasskey.id, id)));
	const [removed] = await db
		.delete(passkeyTable)
		.where(and(ownership, exists(alternatives)))
		.returning({ id: passkeyTable.id });
	if (removed) {
		await recordTeacherActivity(db, 'delete_teacher_passkey', { teacherId });
		return { id: removed.id, deleted: true as const };
	}
	const [remaining] = await db.select({ id: passkeyTable.id }).from(passkeyTable).where(ownership);
	if (!remaining) error(404, 'Clé d’accès introuvable.');
	error(409, 'Ajoutez une autre clé d’accès avant de supprimer la dernière.');
};

export const deleteReviewedPasskey = (db: Pick<Database, 'transaction'>, teacherId: string, command: ReviewedPasskey) =>
	db.transaction(async (tx) => {
		await reviewPasskeyDeletion(tx, teacherId, command);
		return deleteIfAnotherRemains(tx, teacherId, command.id);
	});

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
					try {
						await db.transaction((tx) => deleteIfAnotherRemains(tx, ctx.context.session.user.id, ctx.body.id));
						return ctx.json({ status: true });
					} catch (cause) {
						if (!isHttpError(cause)) throw cause;
						throw new APIError(cause.status === 404 ? 'NOT_FOUND' : 'CONFLICT', { message: cause.body.message });
					}
				}
			)
		}
	};
};
