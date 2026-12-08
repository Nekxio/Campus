import { and, eq, gt, lte } from 'drizzle-orm';
import { importFingerprint } from '../../domain/module-import.js';
import {
	ApprovalError,
	approvalChallengeIdSchema,
	approvalChoices,
	approvalConfirmationSchema,
	approvalToolResult,
	type ApprovalChallenge,
	type ApprovalConfirmation
} from '../../mcp/confirmation.js';
import { remoteMcpResponseBytes } from '../../mcp/limits.js';
import type { Database } from '../db/index.js';
import { mcpApprovals } from '../db/schema.js';
import type { ApprovalImpact } from './approval-impact.js';

const reviewLifetime = 5 * 60_000;
const recoveryLifetime = 24 * 60 * 60_000;
type Store = Pick<Database, 'select' | 'update'>;
type Project = () => Promise<ApprovalImpact | null>;

export type ApprovalBinding = {
	teacherId: string;
	authority: { kind: 'oauth' | 'agent'; id: string; clientId?: string; reference?: string | null };
	rights: readonly string[];
	action: string;
	arguments: unknown;
};

export type ExternalApproval = { impactFingerprint: string; executeBefore: number };
export type ApprovalGuard = {
	confirmationKey?: string;
	check: (tx: Store, project: Project) => Promise<void>;
	inspect: (tx: Store, project: Project) => Promise<void>;
	replay: (tx: Store) => Promise<boolean>;
	completed: (tx: Store) => Promise<boolean>;
	claimExternal: (tx: Store, project: Project) => Promise<ExternalApproval | null>;
	completeExternal: (tx: Store) => Promise<void>;
};

// This signal unwinds the command transaction before a pending review is inserted.
class ReviewNeeded extends Error {
	constructor(readonly impact: ApprovalImpact) {
		super('Approval required');
	}
}

const invalidApproval = (): never => {
	throw new ApprovalError('APPROVAL_INVALID');
};

export const verifyApprovalRequestState = async (db: Pick<Database, 'select'>, state: unknown) => {
	const challenge = approvalChallengeIdSchema.parse(state);
	const [row] = await db
		.select({ id: mcpApprovals.challengeHash })
		.from(mcpApprovals)
		.where(
			and(eq(mcpApprovals.challengeHash, await importFingerprint(challenge)), gt(mcpApprovals.retainUntil, Date.now()))
		);
	if (!row) invalidApproval();
	return challenge;
};

export const withApproval = async <T>(
	db: Database,
	binding: ApprovalBinding,
	confirmation: ApprovalConfirmation | undefined,
	operation: (guard: ApprovalGuard) => Promise<T>,
	{
		now = Date.now,
		maxResponseBytes = remoteMcpResponseBytes,
		authorize
	}: {
		now?: () => number;
		maxResponseBytes?: number;
		authorize?: (tx: Store) => Promise<void>;
	} = {}
): Promise<T> => {
	const proof = confirmation === undefined ? undefined : approvalConfirmationSchema.safeParse(confirmation);
	if (proof && !proof.success) invalidApproval();
	const answer = proof?.data?.answer;
	const challengeHash = proof?.data ? await importFingerprint(proof.data.challenge) : null;
	const bindingHash = await importFingerprint({ version: 1, ...binding, rights: [...new Set(binding.rights)].sort() });
	const boundRow = challengeHash
		? and(eq(mcpApprovals.challengeHash, challengeHash), eq(mcpApprovals.bindingHash, bindingHash))
		: undefined;
	const lookup = async (store: Store) => {
		if (!boundRow) return invalidApproval();
		await authorize?.(store);
		const [row] = await store
			.select()
			.from(mcpApprovals)
			.where(and(boundRow, gt(mcpApprovals.retainUntil, now())));
		return row ?? invalidApproval();
	};
	if (answer && answer !== 'oui') {
		const canceled = await db
			.update(mcpApprovals)
			.set({ state: 'cancelled' })
			.where(and(boundRow, eq(mcpApprovals.state, 'pending'), gt(mcpApprovals.expiresAt, now())))
			.returning({ id: mcpApprovals.challengeHash });
		if (!canceled.length) {
			const row = await lookup(db);
			if (row.state !== 'cancelled') invalidApproval();
		}
		throw new ApprovalError('APPROVAL_CANCELLED');
	}

	const advance = async (tx: Store, from: 'pending' | 'claimed', to: 'claimed' | 'completed', at: number) => {
		const deadline = from === 'pending' ? mcpApprovals.expiresAt : mcpApprovals.retainUntil;
		const updated = await tx
			.update(mcpApprovals)
			.set({ state: to, retainUntil: at + recoveryLifetime })
			.where(and(boundRow, eq(mcpApprovals.state, from), gt(deadline, at)))
			.returning({ id: mcpApprovals.challengeHash });
		if (updated.length !== 1) invalidApproval();
	};

	const authorizePending = async (
		tx: Store,
		project: Project,
		state?: 'claimed' | 'completed'
	): Promise<ExternalApproval | null> => {
		if (!boundRow) {
			await authorize?.(tx);
			const impact = await project();
			if (impact) throw new ReviewNeeded(impact);
			return null;
		}
		const row = await lookup(tx);
		if (row.state !== 'pending') invalidApproval();
		const impact = await project();
		const at = now();
		if (row.expiresAt <= at || impact?.impactFingerprint !== row.impactHash) invalidApproval();
		if (state) await advance(tx, 'pending', state, at);
		return { impactFingerprint: row.impactHash, executeBefore: row.expiresAt };
	};

	const completed = async (tx: Store) => boundRow !== undefined && (await lookup(tx)).state === 'completed';
	const guard: ApprovalGuard = {
		confirmationKey: challengeHash ?? undefined,
		inspect: async (tx, project) => {
			await authorizePending(tx, project);
		},
		check: async (tx, project) => {
			await authorizePending(tx, project, 'completed');
		},
		replay: async (tx) => {
			if (boundRow && !(await completed(tx))) invalidApproval();
			return boundRow !== undefined;
		},
		completed,
		claimExternal: async (tx, project) => {
			if (boundRow) {
				const row = await lookup(tx);
				if (row.state === 'completed') invalidApproval();
				if (row.state === 'claimed') {
					if (row.expiresAt <= now() || (await project())?.impactFingerprint !== row.impactHash) invalidApproval();
					return { impactFingerprint: row.impactHash, executeBefore: row.expiresAt };
				}
			}
			return authorizePending(tx, project, 'claimed');
		},
		completeExternal: async (tx) => {
			if (boundRow && !(await completed(tx))) await advance(tx, 'claimed', 'completed', now());
		}
	};
	try {
		return await operation(guard);
	} catch (cause) {
		if (!(cause instanceof ReviewNeeded)) throw cause;
		const issuedAt = now();
		const expiresAt = issuedAt + reviewLifetime;
		const challenge = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
			byte.toString(16).padStart(2, '0')
		).join('');
		const review: ApprovalChallenge = {
			kind: 'approval_required',
			challenge,
			expiresAt: new Date(expiresAt).toISOString(),
			question: cause.impact.question,
			items: cause.impact.items,
			choices: [...approvalChoices]
		};
		const required = new ApprovalError('APPROVAL_REQUIRED', review);
		// Leave room for the JSON-RPC envelope, including its validated request ID.
		if (new TextEncoder().encode(JSON.stringify(approvalToolResult(required))).byteLength > maxResponseBytes - 1024)
			throw new ApprovalError('APPROVAL_RESPONSE_TOO_LARGE');
		const hash = await importFingerprint(challenge);
		await db.transaction(async (tx) => {
			await tx.delete(mcpApprovals).where(lte(mcpApprovals.retainUntil, issuedAt));
			await tx.insert(mcpApprovals).values({
				challengeHash: hash,
				bindingHash,
				impactHash: cause.impact.impactFingerprint,
				expiresAt,
				retainUntil: expiresAt,
				state: 'pending'
			});
		});
		throw required;
	}
};
