import { AsyncLocalStorage } from 'node:async_hooks';
import { and, desc, eq, like, lte, or, sql, type SQL } from 'drizzle-orm';
import type { TeacherActivityAction } from '../../domain/teacher-activity.js';
import { importFingerprint } from '../../domain/module-import.js';
import type { Database } from '../db/index.js';
import { teacherActivity } from '../db/teacher-activity.schema.js';

type Origin = { teacherId: string } & (
	{ kind: 'teacher' } | { kind: 'oauth'; grantId: string; clientId: string } | { kind: 'key'; grantId: string }
);
type WriteStore = Pick<Database, 'insert' | 'delete'> & Partial<Pick<Database, 'batch'>>;
type Outcome = typeof teacherActivity.$inferSelect.outcome;
const origin = new AsyncLocalStorage<Origin>();
const activityLimit = 500;
const retentionMs = 30 * 24 * 60 * 60 * 1000;

const cleanupReceiptPrefix = async (scope: string) => `${await importFingerprint({ cleanupScope: scope })}:`;

const activityReplayHash = async (
	teacherId: string,
	action: TeacherActivityAction,
	receiptKey?: string,
	cleanupScope?: string
) => {
	if (!receiptKey) return null;
	const hash = await importFingerprint(receiptKey);
	if (!cleanupScope) return hash;
	const scopedHash = (await cleanupReceiptPrefix(cleanupScope)) + hash;
	// Preserve the original activity and its attribution when replaying an ungrouped receipt.
	return sql<string>`case when exists (
		select 1 from ${teacherActivity}
		where ${teacherActivity.teacherId} = ${teacherId} and ${teacherActivity.action} = ${action}
		and ${teacherActivity.replayHash} = ${hash}
	) then ${hash} else ${scopedHash} end`;
};

export const withTeacherActivity = <T>(principal: Origin, operation: () => T): T => origin.run(principal, operation);

export const teacherActivityGrantId = (consentId: string, reference: string | null) =>
	importFingerprint({ consentId, reference });

const prune = (db: Pick<Database, 'delete'>, teacherId: string, now: Date) =>
	db.delete(teacherActivity).where(
		and(
			eq(teacherActivity.teacherId, teacherId),
			or(
				lte(teacherActivity.occurredAt, new Date(+now - retentionMs)),
				sql`(${teacherActivity.occurredAt}, ${teacherActivity.receipt}) <= (
						select ${teacherActivity.occurredAt}, ${teacherActivity.receipt}
						from ${teacherActivity}
						where ${teacherActivity.teacherId} = ${teacherId}
						order by ${teacherActivity.occurredAt} desc, ${teacherActivity.receipt} desc
						limit 1 offset ${activityLimit}
					)`
			)
		)
	);

export const recordTeacherActivity = async (
	tx: WriteStore,
	action: TeacherActivityAction,
	options: {
		teacherId?: string;
		receiptKey?: string;
		cleanupScope?: string;
		outcome?: Outcome;
		now?: Date;
		occurredAt?: Date;
	} = {}
) => {
	const actor = origin.getStore();
	const teacherId = options.teacherId ?? actor?.teacherId;
	if (!teacherId) return;
	if (actor && actor.teacherId !== teacherId) throw new Error('Activity actor and owner differ');
	const now = options.now ?? new Date();
	const occurredAt = options.occurredAt ?? now;
	if (+occurredAt <= +now - retentionMs) return;
	const replayHash = await activityReplayHash(teacherId, action, options.receiptKey, options.cleanupScope);
	const insert = tx
		.insert(teacherActivity)
		.values({
			teacherId,
			receipt: crypto.randomUUID(),
			kind: actor?.kind ?? 'teacher',
			clientId: actor?.kind === 'oauth' ? actor.clientId : null,
			grantId: actor && actor.kind !== 'teacher' ? actor.grantId : null,
			action,
			outcome: options.outcome ?? 'succeeded',
			occurredAt,
			replayHash
		})
		.onConflictDoNothing({ target: [teacherActivity.teacherId, teacherActivity.action, teacherActivity.replayHash] });
	const pruneHistory = prune(tx, teacherId, now);
	if (tx.batch) await tx.batch([insert, pruneHistory]);
	else {
		await insert;
		await pruneHistory;
	}
};

// Delegated module writes record the outer import or patch, which can include a rubric.
export const recordBrowserTeacherActivity = async (tx: WriteStore, action: TeacherActivityAction) => {
	if (origin.getStore()?.kind === 'teacher') await recordTeacherActivity(tx, action);
};

export const listTeacherActivity = async (
	db: Pick<Database, 'select' | 'delete'>,
	teacherId: string,
	{ grantId, now = new Date() }: { grantId?: string; now?: Date } = {}
) => {
	await prune(db, teacherId, now);
	const rows = await db
		.select({
			receipt: teacherActivity.receipt,
			kind: teacherActivity.kind,
			clientId: teacherActivity.clientId,
			grantId: teacherActivity.grantId,
			action: teacherActivity.action,
			outcome: teacherActivity.outcome,
			occurredAt: teacherActivity.occurredAt
		})
		.from(teacherActivity)
		.where(and(eq(teacherActivity.teacherId, teacherId), grantId ? eq(teacherActivity.grantId, grantId) : undefined))
		.orderBy(desc(teacherActivity.occurredAt), desc(teacherActivity.receipt))
		.limit(50);
	return rows.map(({ occurredAt, ...row }) => ({ ...row, occurredAt: occurredAt.toISOString() }));
};

const completePendingActivity = (
	tx: Pick<Database, 'update'>,
	teacherId: string,
	action: TeacherActivityAction,
	matches: SQL | undefined,
	when?: SQL
) =>
	tx
		.update(teacherActivity)
		.set({ outcome: 'succeeded' })
		.where(
			and(
				eq(teacherActivity.teacherId, teacherId),
				eq(teacherActivity.action, action),
				eq(teacherActivity.outcome, 'cleanup_pending'),
				matches,
				when
			)
		);

export const teacherActivityCompletion = (
	tx: Pick<Database, 'update'>,
	teacherId: string,
	action: TeacherActivityAction,
	replayHash: string,
	when?: SQL
) => completePendingActivity(tx, teacherId, action, eq(teacherActivity.replayHash, replayHash), when);

export const finishTeacherActivityCleanupScope = async (
	tx: Pick<Database, 'update'>,
	teacherId: string,
	action: TeacherActivityAction,
	scope: string,
	legacyReceiptKey?: string
) =>
	completePendingActivity(
		tx,
		teacherId,
		action,
		or(
			like(teacherActivity.replayHash, `${await cleanupReceiptPrefix(scope)}%`),
			legacyReceiptKey ? eq(teacherActivity.replayHash, await importFingerprint(legacyReceiptKey)) : undefined
		)
	);

export const finishTeacherActivityCleanup = async (
	tx: Pick<Database, 'update'>,
	teacherId: string | undefined,
	action: TeacherActivityAction,
	receiptKey: string
) => {
	const owner = teacherId ?? origin.getStore()?.teacherId;
	if (owner) await teacherActivityCompletion(tx, owner, action, await importFingerprint(receiptKey));
};
