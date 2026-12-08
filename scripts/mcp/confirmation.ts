import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
	ApprovalError,
	approvalForm,
	confirmationFromForm,
	type ApprovalConfirmation
} from '../../src/lib/mcp/confirmation.js';

export const withStdioApproval = async <T>(
	server: Pick<Server, 'getClientCapabilities' | 'elicitInput'>,
	signal: AbortSignal,
	confirmation: ApprovalConfirmation | undefined,
	operation: (proof?: ApprovalConfirmation) => Promise<T>
) => {
	try {
		return await operation(confirmation);
	} catch (cause) {
		if (
			confirmation ||
			!(cause instanceof ApprovalError) ||
			!cause.review ||
			!server.getClientCapabilities()?.elicitation?.form
		)
			throw cause;
		const review = cause.review;
		if (signal.aborted) throw new ApprovalError('APPROVAL_CANCELLED');
		let result: unknown;
		try {
			result = await server.elicitInput(approvalForm(review), { signal, timeout: 5 * 60_000 });
		} catch {
			throw new ApprovalError('APPROVAL_CANCELLED');
		}
		if (signal.aborted) throw new ApprovalError('APPROVAL_CANCELLED');
		return operation(confirmationFromForm(review.challenge, result));
	}
};
