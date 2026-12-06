import {
	createAgentClassSchema,
	addAgentStudentsSchema,
	classRosterSchema
} from '../../src/lib/domain/roster-agent.js';
import { idSchema } from '../../src/lib/domain/contracts.js';
import { correctionContextSchema, proposalReceiptSchema, type CreateProposal } from '../../src/lib/domain/proposals.js';
import { z } from 'zod';
import { quizContextSchema, type QuizContextRequest, type AgentQuizPatch } from '../../src/lib/domain/quiz-agent.js';
import { quizDraftReceiptSchema, type QuizDraftWrite } from '../../src/lib/domain/quiz-content.js';
import type { ModulePatchImport } from '../../src/lib/domain/module-patch.js';
import { importContextSchema, importReceiptSchema, type ModuleImport } from '../../src/lib/domain/module-import.js';
import { httpFailure, McpOperationError, responseTooLarge, unavailableFailure } from '../../src/lib/mcp/failure.js';
import { localMcpResponseBytes, mcpHttpRequestBytes } from '../../src/lib/mcp/limits.js';
import {
	ApprovalError,
	approvalChallengeSchema,
	approvalErrorCodeSchema,
	approvalHeaders,
	type ApprovalConfirmation
} from '../../src/lib/mcp/confirmation.js';

type ApprovalSubmission = { invocation: string; confirmation?: ApprovalConfirmation };

export const agentConnectionSchema = z
	.strictObject({
		version: z.literal(1),
		origin: z.url(),
		key: z.string().regex(/^coursely_[A-Za-z\d_]{64,200}$/),
		keyId: z.string().min(1),
		teacherId: z.string().min(1),
		expiresAt: z.iso.datetime()
	})
	.superRefine((config, ctx) => {
		const url = new URL(config.origin);
		const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
		if (
			(url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) ||
			url.username ||
			url.password ||
			url.search ||
			url.hash ||
			url.pathname !== '/'
		)
			ctx.addIssue({
				code: 'custom',
				path: ['origin'],
				message: 'Use an exact HTTPS origin, or HTTP loopback for development.'
			});
	});
export type AgentConnection = z.infer<typeof agentConnectionSchema>;
export class AgentApiError extends McpOperationError {
	constructor(
		public readonly status: number,
		message: string,
		retryAfter?: string | null,
		internalFailure = false
	) {
		const delay = Number(retryAfter);
		super(
			internalFailure
				? unavailableFailure(true, false)
				: httpFailure(status, true, Number.isSafeInteger(delay) && delay > 0 ? delay : undefined),
			message
		);
	}
}

const throwNetworkFailure = (cause: unknown): never => {
	throw new McpOperationError(unavailableFailure(true, true), 'Campus network request failed.', { cause });
};

export function agentClient(config: AgentConnection, fetcher: typeof fetch = fetch) {
	const checked = agentConnectionSchema.parse(config);
	const origin = new URL(checked.origin).origin;
	async function request(path: string, method = 'GET', body?: unknown, approval?: ApprovalSubmission) {
		if (Date.parse(checked.expiresAt) <= Date.now())
			throw new McpOperationError(
				httpFailure(401),
				'The agent key has expired. Issue a replacement through the operator command.'
			);
		const payload = body === undefined ? undefined : JSON.stringify(body);
		if (payload !== undefined && Buffer.byteLength(payload) > mcpHttpRequestBytes)
			throw new McpOperationError(httpFailure(413), 'The request exceeds the Campus agent request limit.');
		const response = await fetcher(origin + path, {
			method,
			redirect: 'error',
			signal: AbortSignal.timeout(15000),
			headers: {
				Authorization: 'Bearer ' + checked.key,
				Accept: 'application/json',
				...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
				...(approval ? { [approvalHeaders.invocation]: approval.invocation } : {}),
				...(approval?.confirmation
					? {
							[approvalHeaders.challenge]: approval.confirmation.challenge,
							[approvalHeaders.answer]: approval.confirmation.answer
						}
					: {})
			},
			body: payload
		}).catch(throwNetworkFailure);
		const reader = response.body?.getReader();
		if (!reader) throw new Error('Campus returned an empty response.');
		let size = 0;
		const decoder = new TextDecoder();
		const chunks: string[] = [];
		try {
			while (true) {
				const { done, value } = await reader.read().catch(throwNetworkFailure);
				if (done) break;
				size += value.length;
				if (size > localMcpResponseBytes) {
					void reader.cancel().catch(() => undefined);
					throw new McpOperationError(responseTooLarge);
				}
				chunks.push(decoder.decode(value, { stream: true }));
			}
		} finally {
			reader.releaseLock();
		}
		chunks.push(decoder.decode());
		let parsed: unknown;
		try {
			parsed = JSON.parse(chunks.join(''));
		} catch {
			throw new Error('Campus returned an invalid JSON response.');
		}
		if (!response.ok) {
			const message =
				parsed && typeof parsed === 'object' && 'message' in parsed && typeof parsed.message === 'string'
					? parsed.message.replaceAll(checked.key, '[redacted]').slice(0, 1000)
					: 'Campus refused this operation.';
			const failure = parsed && typeof parsed === 'object' && 'failure' in parsed ? parsed.failure : null;
			const code = failure && typeof failure === 'object' && 'code' in failure ? failure.code : null;
			const approvalCode = approvalErrorCodeSchema.safeParse(code);
			if (approvalCode.success) {
				const review =
					parsed && typeof parsed === 'object' && 'review' in parsed
						? approvalChallengeSchema.safeParse(parsed.review)
						: undefined;
				if (response.status === 409 && approvalCode.data === 'APPROVAL_REQUIRED' && review?.success)
					throw new ApprovalError(approvalCode.data, review.data);
				if (
					response.status === (approvalCode.data === 'APPROVAL_RESPONSE_TOO_LARGE' ? 413 : 409) &&
					approvalCode.data !== 'APPROVAL_REQUIRED'
				)
					throw new ApprovalError(approvalCode.data);
			}
			if (response.status === 413 && code === responseTooLarge.code) throw new McpOperationError(responseTooLarge);
			const internalFailure = response.status === 503 && code === 'INTERNAL_ERROR';
			throw new AgentApiError(response.status, message, response.headers.get('retry-after'), internalFailure);
		}
		return parsed;
	}
	return {
		origin,
		async createClass(input: z.infer<typeof createAgentClassSchema>) {
			return z
				.strictObject({ id: idSchema })
				.parse(await request('/api/agent/classes', 'POST', createAgentClassSchema.parse(input)));
		},
		async classRoster(classId: string) {
			return classRosterSchema.parse(
				await request('/api/agent/roster?classId=' + encodeURIComponent(idSchema.parse(classId)))
			);
		},
		async addStudents(input: z.infer<typeof addAgentStudentsSchema>) {
			return z
				.strictObject({
					classId: idSchema,
					revision: z.int().positive(),
					studentIds: z.array(idSchema)
				})
				.parse(await request('/api/agent/roster', 'POST', addAgentStudentsSchema.parse(input)));
		},
		async quizContext(input: QuizContextRequest) {
			const query = new URLSearchParams({
				moduleId: input.moduleId,
				...(input.contextId ? { contextId: input.contextId } : {}),
				...(input.quizId ? { quizId: input.quizId } : {})
			});
			return quizContextSchema.parse(await request('/api/agent/quizzes/context?' + query));
		},
		async createQuiz(input: QuizDraftWrite) {
			return quizDraftReceiptSchema.parse(await request('/api/agent/quizzes', 'POST', input));
		},
		async patchQuiz(input: AgentQuizPatch, approval?: ApprovalSubmission) {
			return quizDraftReceiptSchema.parse(
				await request('/api/agent/quizzes/' + encodeURIComponent(input.id), 'PATCH', input, approval)
			);
		},
		async context(moduleId?: string) {
			return importContextSchema.parse(
				await request('/api/agent/context' + (moduleId ? '?moduleId=' + encodeURIComponent(moduleId) : ''))
			);
		},
		async correctionContext(moduleId: string, contextId: string, studentId?: string) {
			const query = new URLSearchParams({
				moduleId,
				contextId,
				...(studentId ? { studentId } : {})
			});
			return correctionContextSchema.parse(await request('/api/agent/correction-context?' + query));
		},
		async propose(input: CreateProposal) {
			return proposalReceiptSchema.parse(await request('/api/agent/proposals', 'POST', input));
		},
		async import(action: 'create' | 'update', input: ModuleImport | ModulePatchImport, approval?: ApprovalSubmission) {
			return importReceiptSchema.parse(
				await request(
					'/api/agent/modules' + (action === 'update' ? '/' + input.moduleId : ''),
					action === 'create' ? 'POST' : 'PATCH',
					input,
					approval
				)
			);
		}
	};
}
