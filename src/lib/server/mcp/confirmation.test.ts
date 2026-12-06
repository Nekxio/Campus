import { createClient, type Client } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { approvalChallengeSchema, type ApprovalConfirmation } from '../../mcp/confirmation.js';
import { createDatabase, type Database } from '../db/index.js';
import { mcpApprovals, modules } from '../db/schema.js';
import { affected, projectApprovalImpact } from './approval-impact.js';
import { approvedWrite } from './approved-write.js';
import { withApproval, type ApprovalBinding, type ApprovalGuard } from './confirmation.js';

let client: Client;
let db: Database;
let time: number;
const target = 'fictional-target';
const title = 'Nom fictif';
const binding: ApprovalBinding = {
	teacherId: 'fictional-teacher',
	authority: { kind: 'oauth', id: 'grant-1', clientId: 'client-1', reference: 'persistent:fictional' },
	rights: ['modules:read', 'modules:write'],
	action: 'fictional_operation',
	arguments: { target, revision: 1, content: 'Private fictional content' }
};

beforeEach(async () => {
	time = Date.now();
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	await db.insert(modules).values({ id: target, title });
});
afterEach(() => client.close());

const project = (evidence: unknown) =>
	projectApprovalImpact({
		operation: binding.action,
		subject: { id: target, name: title },
		question: 'la suppression',
		command: binding.arguments,
		evidence,
		items: [affected('module', target, title, 'module fictif supprimé')]
	});

const run = (
	confirmation?: ApprovalConfirmation,
	submission = binding,
	execute: (guard: ApprovalGuard) => Promise<unknown> = change
) => withApproval(db, submission, confirmation, execute, { now: () => time });

const change = (guard: ApprovalGuard) =>
	db.transaction(async (tx) => {
		// Represents the tool's existing idempotency receipt.
		if (await guard.completed(tx)) return { saved: true };
		await guard.check(tx, async () => {
			const [row] = await tx.select().from(modules).where(eq(modules.id, target));
			return project(row);
		});
		await tx.delete(modules).where(eq(modules.id, target));
		return { saved: true };
	});

const review = async () => {
	try {
		await run();
		throw new Error('Review was bypassed');
	} catch (cause) {
		expect(cause).toMatchObject({ code: 'APPROVAL_REQUIRED' });
		return approvalChallengeSchema.parse((cause as { review?: unknown }).review);
	}
};

it('issues a private preview, persists only hashes, and makes Autre a final cancellation', async () => {
	const preview = await review();
	expect(preview.question).toContain(title);
	expect(preview.question).toContain('module fictif supprimé');
	expect(preview.choices).toEqual(['Oui', 'Non', 'Autre']);
	expect(await db.select().from(modules)).toHaveLength(1);
	const [stored] = await db.select().from(mcpApprovals);
	expect(Object.keys(stored).sort()).toEqual([
		'bindingHash',
		'challengeHash',
		'expiresAt',
		'impactHash',
		'retainUntil',
		'state'
	]);
	expect(Object.values(stored).filter((value) => typeof value === 'string')).toEqual([
		expect.stringMatching(/^[0-9a-f]{64}$/),
		expect.stringMatching(/^[0-9a-f]{64}$/),
		expect.stringMatching(/^[0-9a-f]{64}$/),
		'pending'
	]);
	expect(stored.challengeHash).not.toBe(preview.challenge);
	await expect(run({ challenge: preview.challenge, answer: 'autre' })).rejects.toMatchObject({
		code: 'APPROVAL_CANCELLED'
	});
	await expect(run({ challenge: preview.challenge, answer: 'oui' })).rejects.toMatchObject({
		code: 'APPROVAL_INVALID'
	});
	expect(await db.select().from(modules)).toHaveLength(1);
});

it('binds the actor, exact grant, client, rights, tool, complete outer command and live revision', async () => {
	const { challenge } = await review();
	const yes = { challenge, answer: 'oui' } as const;
	for (const attempt of [
		{ ...binding, teacherId: 'another-teacher' },
		{ ...binding, authority: { ...binding.authority, id: 'new-grant-same-client' } },
		{ ...binding, authority: { ...binding.authority, reference: 'different-grant-reference' } },
		{ ...binding, authority: { ...binding.authority, clientId: 'another-client' } },
		{ ...binding, rights: ['modules:read'] },
		{ ...binding, action: 'different_tool' },
		{ ...binding, arguments: { ...(binding.arguments as object), target: 'another-target' } },
		{ ...binding, arguments: { ...(binding.arguments as object), content: 'Different wrapper text' } }
	]) {
		await expect(run(yes, attempt)).rejects.toMatchObject({ code: 'APPROVAL_INVALID' });
	}
	await db.update(modules).set({ revision: 2 }).where(eq(modules.id, target));
	await expect(run(yes)).rejects.toMatchObject({ code: 'APPROVAL_INVALID' });
	expect(await db.select().from(modules)).toHaveLength(1);
});

it('executes at most once across an interrupted transaction, duplicate calls and receipt replay', async () => {
	const { challenge } = await review();
	const yes = { challenge, answer: 'oui' } as const;
	await expect(
		run(yes, binding, (guard) =>
			approvedWrite(
				db,
				guard,
				async (tx) => project((await tx.select().from(modules))[0]),
				async (tx) => {
					await tx.delete(modules).where(eq(modules.id, target));
					throw new Error('Rolled back after claiming');
				},
				{ saved: true }
			)
		)
	).rejects.toThrow('Rolled back');
	expect(await db.select().from(modules)).toHaveLength(1);
	expect(await db.select({ state: mcpApprovals.state }).from(mcpApprovals)).toEqual([{ state: 'pending' }]);
	const executions = vi.fn(async () => {});
	const operation = (guard: ApprovalGuard) =>
		db.transaction(async (tx) => {
			if (await guard.completed(tx)) return { saved: true };
			await guard.check(tx, async () => project((await tx.select().from(modules))[0]));
			await tx.delete(modules).where(eq(modules.id, target));
			await executions();
			return { saved: true };
		});
	const rotated = { ...binding, rights: [...binding.rights].reverse() };
	const duplicates = await Promise.allSettled([run(yes, binding, operation), run(yes, rotated, operation)]);
	expect(duplicates).toContainEqual({ status: 'fulfilled', value: { saved: true } });
	for (const result of duplicates) {
		if (result.status === 'rejected') expect(result.reason).toMatchObject({ code: 'TRANSACTION_ACTIVE' });
	}
	await expect(run(yes, rotated, operation)).resolves.toEqual({ saved: true });
	time += 6 * 60_000;
	await expect(run(yes, rotated, operation)).resolves.toEqual({ saved: true });
	expect(executions).toHaveBeenCalledTimes(1);
	expect(await db.select().from(modules)).toEqual([]);
});

it('rejects generic approval, expiration and projections that cannot fit in full', async () => {
	const { challenge, expiresAt } = await review();
	await expect(run({ challenge, answer: true } as unknown as ApprovalConfirmation)).rejects.toMatchObject({
		code: 'APPROVAL_INVALID'
	});
	time = Date.parse(expiresAt);
	await expect(run({ challenge, answer: 'oui' })).rejects.toMatchObject({ code: 'APPROVAL_INVALID' });
	await expect(withApproval(db, binding, undefined, change, { maxResponseBytes: 1200 })).rejects.toMatchObject({
		code: 'APPROVAL_RESPONSE_TOO_LARGE'
	});
	expect(await db.select().from(mcpApprovals)).toHaveLength(1);
	expect(await db.select().from(modules)).toHaveLength(1);
});

it('recovers the same external approval after an ambiguous RPC outcome and keeps its original write deadline', async () => {
	const { challenge, expiresAt } = await review();
	const yes = { challenge, answer: 'oui' } as const;
	const projectLive = vi.fn(async () => project((await db.select().from(modules))[0]));
	const claim = (guard: ApprovalGuard) =>
		db.transaction((tx) => guard.claimExternal(tx, async () => project((await tx.select().from(modules))[0])));
	const first = await run(yes, binding, claim);
	expect(first).toMatchObject({ executeBefore: Date.parse(expiresAt) });
	await expect(run(yes, binding, claim)).resolves.toEqual(first);
	await expect(
		run(yes, binding, (guard) => db.transaction((tx) => guard.claimExternal(tx, () => project({ revision: 2 }))))
	).rejects.toMatchObject({ code: 'APPROVAL_INVALID' });
	time = Date.parse(expiresAt) + 1;
	await expect(
		run(yes, binding, (guard) => db.transaction((tx) => guard.claimExternal(tx, projectLive)))
	).rejects.toMatchObject({ code: 'APPROVAL_INVALID' });
	expect(projectLive).not.toHaveBeenCalled();
	// A caller that first reads an exact DO receipt can still complete SQL recovery.
	await run(yes, binding, (guard) => db.transaction((tx) => guard.completeExternal(tx)));
	expect((await db.select().from(mcpApprovals))[0].state).toBe('completed');
});
