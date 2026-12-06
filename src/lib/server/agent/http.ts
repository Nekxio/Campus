import type { RosterAgentAction } from '../../domain/roster-agent.js';
import type { ProposalAgentAction } from '../../domain/proposals.js';
import type { QuizAgentAction } from '../../domain/quiz-agent.js';
import { error, isHttpError, json, type RequestEvent } from '@sveltejs/kit';
import type { z } from 'zod';
import type { Database } from '../db/index.js';
import { createDatabase } from '../db/index.js';
import { withAgentAuth } from '../auth/runtime.js';
import { isTransientFailureReason, privateFailureReason } from '../auth/failure-reason.js';
import { agentBearer, authenticateAgent, requireRubricPermission } from './keys.js';
import { readTeachingJson } from '../teaching/http.js';
import { validationFields } from '../../domain/teaching.js';
import type { AgentAction } from '../../domain/module-import.js';
import {
	failureMessages,
	httpFailure,
	McpOperationError,
	responseTooLarge,
	unavailableFailure
} from '../../mcp/failure.js';
import { localMcpResponseBytes } from '../../mcp/limits.js';

const agentResponse = (body: unknown, status = 200) => {
	const bytes = new TextEncoder().encode(JSON.stringify(body));
	if (bytes.byteLength > localMcpResponseBytes)
		return json(
			{ message: failureMessages.RESPONSE_TOO_LARGE, failure: responseTooLarge },
			{
				status: 413,
				headers: { 'Cache-Control': 'private, no-store' }
			}
		);
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(bytes);
			controller.close();
		}
	});
	return new Response(stream, {
		status,
		headers: {
			'Cache-Control': 'private, no-store',
			'Content-Type': 'application/json',
			'Content-Length': String(bytes.byteLength)
		}
	});
};
function sameOriginWhenProvided(event: RequestEvent) {
	const origin = event.request.headers.get('origin');
	if ((origin && origin !== event.url.origin) || event.request.headers.get('sec-fetch-site') === 'cross-site')
		error(403, 'Origine de la requête refusée.');
}
async function handleAgent(
	event: RequestEvent,
	action: AgentAction | ProposalAgentAction | QuizAgentAction | RosterAgentAction,
	operation: (db: Database, principal: Awaited<ReturnType<typeof authenticateAgent>>) => Promise<unknown>
) {
	try {
		const key = agentBearer(event.request);
		sameOriginWhenProvided(event);
		return await withAgentAuth(async (auth, client) => {
			const principal = await authenticateAgent(auth, client, key, action);
			const result = await operation(createDatabase(client), principal);
			return result instanceof Response ? result : agentResponse(result);
		});
	} catch (cause) {
		if (cause instanceof McpOperationError && cause.failure.code === 'RATE_LIMITED') {
			const { failure } = cause;
			const headers = new Headers({ 'Cache-Control': 'private, no-store' });
			if (failure.retryAfterSeconds !== undefined) headers.set('Retry-After', String(failure.retryAfterSeconds));
			return json({ message: failureMessages[failure.code], failure }, { status: 429, headers });
		}
		if (isHttpError(cause))
			return agentResponse({ message: cause.body.message, failure: httpFailure(cause.status) }, cause.status);
		const failure = unavailableFailure(true, isTransientFailureReason(privateFailureReason(cause)));
		return agentResponse({ message: failureMessages[failure.code], failure }, 503);
	}
}
export function agentRead(
	operation: (db: Database, event: RequestEvent) => Promise<unknown>,
	action: 'read' | 'proposal_read' | 'quiz_read' | RosterAgentAction = 'read'
) {
	return (event: RequestEvent) => handleAgent(event, action, (db) => operation(db, event));
}
export function agentWrite<S extends z.ZodType>(
	action: 'create' | 'update' | 'proposal_create' | 'quiz_write' | RosterAgentAction,
	schema: S,
	operation: (db: Database, teacherId: string, input: z.output<S>) => Promise<unknown>
) {
	return (event: RequestEvent) =>
		handleAgent(event, action, async (db, principal) => {
			const parsed = schema.safeParse(await readTeachingJson(event.request));
			if (!parsed.success)
				return agentResponse(
					{ message: 'Vérifiez les champs de l’import.', fields: validationFields(parsed.error) },
					422
				);
			if (parsed.data && typeof parsed.data === 'object' && 'rubric' in parsed.data && parsed.data.rubric)
				requireRubricPermission(principal.permissions);
			const removals =
				parsed.data && typeof parsed.data === 'object' && 'remove' in parsed.data ? parsed.data.remove : null;
			if (
				removals &&
				typeof removals === 'object' &&
				['assessments', 'groups', 'lines', 'results', 'deadlineAssessments'].some((key) => key in removals)
			)
				requireRubricPermission(principal.permissions);
			return operation(db, principal.teacherId, parsed.data);
		});
}
