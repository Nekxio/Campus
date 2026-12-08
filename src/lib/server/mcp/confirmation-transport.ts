import {
	CLIENT_CAPABILITIES_META_KEY,
	PROTOCOL_VERSION_META_KEY,
	inputRequired,
	type ServerContext,
	type ServerOptions
} from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
	ApprovalError,
	approvalChallengeIdSchema,
	approvalForm,
	approvalToolResult,
	confirmationFromForm,
	type ApprovalConfirmation
} from '../../mcp/confirmation.js';
import type { Database } from '../db/index.js';
import { verifyApprovalRequestState } from './confirmation.js';

const requestName = 'campus-approval';
const formCapability = z.object({ elicitation: z.object({ form: z.object({}) }) });

const offersNativeApproval = ({ mcpReq }: ServerContext) => {
	const meta = mcpReq.envelope as Record<string, unknown> | undefined;
	return (
		meta?.[PROTOCOL_VERSION_META_KEY] === '2026-07-28' &&
		formCapability.safeParse(meta?.[CLIENT_CAPABILITIES_META_KEY]).success
	);
};

export const remoteApprovalOptions = (db: Pick<Database, 'select'>) =>
	({
		inputRequired: { legacyShim: false },
		requestState: { verify: (state: string) => verifyApprovalRequestState(db, state) }
	}) satisfies Pick<ServerOptions, 'inputRequired' | 'requestState'>;

export const readRemoteApproval = (
	context: ServerContext,
	fallback: ApprovalConfirmation | undefined
): ApprovalConfirmation | undefined => {
	const state = context.mcpReq.requestState();
	const responses = context.mcpReq.inputResponses;
	const dropped = context.mcpReq.droppedInputResponseKeys;
	if (state === undefined && responses === undefined && !dropped?.length) return fallback;
	const token = approvalChallengeIdSchema.safeParse(state);
	if (
		!offersNativeApproval(context) ||
		fallback ||
		!token.success ||
		dropped?.length ||
		!responses ||
		Object.keys(responses).length !== 1 ||
		!Object.hasOwn(responses, requestName)
	)
		throw new ApprovalError('APPROVAL_INVALID');
	return confirmationFromForm(token.data, responses[requestName]);
};

export const remoteApprovalResult = (cause: ApprovalError, context: ServerContext) => {
	const review = cause.review;
	if (!review || !offersNativeApproval(context)) return approvalToolResult(cause);
	return inputRequired({
		inputRequests: { [requestName]: inputRequired.elicit(approvalForm(review)) },
		requestState: review.challenge
	});
};
