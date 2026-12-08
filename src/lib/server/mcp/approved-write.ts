import type { Database } from '../db/index.js';
import type { ApprovalImpact } from './approval-impact.js';
import type { ApprovalGuard } from './confirmation.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

// These services have no business receipt. The approval row is their durable
// acknowledgement, and the same transaction advances it and applies the change.
export const approvedWrite = <T, R>(
	db: Pick<Database, 'transaction'>,
	approval: ApprovalGuard,
	project: (tx: Transaction) => Promise<ApprovalImpact | null>,
	write: (tx: Transaction) => Promise<T>,
	receipt: R
) =>
	db.transaction(async (tx) => {
		if (await approval.completed(tx)) return receipt;
		await approval.check(tx, () => project(tx));
		const result = await write(tx);
		// The write may revoke the grant that check already authorized.
		return approval.confirmationKey ? receipt : result;
	});
