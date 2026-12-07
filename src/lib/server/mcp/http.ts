import { createMcpHandler } from '@modelcontextprotocol/server';
import { isHttpError, json, error } from '@sveltejs/kit';
import type { Client } from '@libsql/client/web';
import { basicMcpScopes } from '../../domain/remote-mcp.js';
import type { Auth } from '../auth.js';
import { createDatabase } from '../db/index.js';
import { authenticateMcp } from './principal.js';
import { createRemoteMcp, requiredToolScopes } from './tools.js';
import { withBoundedAuthRequest } from '../auth/request-body.js';
import type { TeachingToolDependencies } from './teaching-tools.js';
import {
	failureMessages,
	httpFailure,
	isMcpRequestId,
	McpOperationError,
	responseTooLarge,
	unavailableFailure,
	validationFailure
} from '../../mcp/failure.js';
import { mcpHttpRequestBytes, remoteMcpResponseBytes } from '../../mcp/limits.js';

const boundMcpResponse = async (response: Response) => {
	const headers = new Headers(response.headers);
	headers.set('Cache-Control', 'private, no-store');
	const reader = response.body?.getReader();
	if (!reader) return new Response(null, { status: response.status, headers });
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		while (true) {
			const chunk = await reader.read();
			if (chunk.done) break;
			size += chunk.value.byteLength;
			if (size > remoteMcpResponseBytes) {
				void reader.cancel().catch(() => undefined);
				throw new McpOperationError(responseTooLarge);
			}
			chunks.push(chunk.value);
		}
	} finally {
		reader.releaseLock();
	}
	const body = size
		? new ReadableStream<Uint8Array>({
				start(controller) {
					for (const chunk of chunks) controller.enqueue(chunk);
					controller.close();
				}
			})
		: null;
	return new Response(body, { status: response.status, headers });
};

export const mcpChallenge = (origin: string, scopes: readonly string[] = basicMcpScopes, status = 401) => ({
	status,
	headers: {
		'Cache-Control': 'private, no-store',
		'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${scopes.join(' ')}"${status === 403 ? ', error="insufficient_scope"' : ''}`
	}
});
export async function handleRemoteMcp(
	request: Request,
	auth: Auth,
	client: Client,
	origin: string,
	dependencies: TeachingToolDependencies = {}
) {
	try {
		const claimed = request.headers.get('origin');
		if ((claimed && claimed !== origin) || request.headers.get('sec-fetch-site') === 'cross-site')
			error(403, 'Origine refusée.');
		const principal = await authenticateMcp(auth, client, origin, request);
		if (request.method !== 'POST')
			return new Response(null, {
				status: 405,
				headers: { Allow: 'POST', 'Cache-Control': 'no-store' }
			});
		if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
			error(415, 'Données JSON requises.');
		return await withBoundedAuthRequest(request, mcpHttpRequestBytes, async (bounded) => {
			const payload = await bounded.text();
			let message: unknown;
			try {
				message = JSON.parse(payload);
			} catch {
				error(400, 'Requête JSON invalide.');
			}
			if (!message || typeof message !== 'object' || Array.isArray(message)) error(400, 'Requête MCP invalide.');
			const envelope = message as Record<string, unknown>;
			if (Object.hasOwn(envelope, 'id') && !isMcpRequestId(envelope.id))
				return json(
					{
						jsonrpc: '2.0',
						id: null,
						error: { code: -32600, message: 'Identifiant MCP invalide.', data: validationFailure }
					},
					{ status: 400, headers: { 'Cache-Control': 'private, no-store' } }
				);
			if (envelope.method === 'subscriptions/listen')
				return json(
					{
						jsonrpc: '2.0',
						id: envelope.id ?? null,
						error: { code: -32601, message: 'Méthode non disponible.' }
					},
					{ status: request.headers.get('mcp-protocol-version') === '2026-07-28' ? 404 : 200 }
				);
			if (envelope.method === 'tools/call' && envelope.params && typeof envelope.params === 'object') {
				const params = envelope.params as Record<string, unknown>;
				const required = requiredToolScopes(String(params.name), params.arguments);
				if (!required.every((scope) => principal.scopes.includes(scope)))
					return json(
						{ error: 'insufficient_scope', failure: httpFailure(403) },
						mcpChallenge(origin, [...new Set([...principal.scopes, ...required])], 403)
					);
			}
			const handler = createMcpHandler(
				() => createRemoteMcp(createDatabase(client), principal, { ...dependencies, origin }),
				{
					legacy: 'stateless',
					responseMode: 'json',
					maxRequestBodySize: mcpHttpRequestBytes,
					keepAliveMs: 0
				}
			);
			try {
				const response = await handler.fetch(
					new Request(bounded.url, {
						method: 'POST',
						headers: bounded.headers,
						body: payload,
						signal: bounded.signal
					})
				);
				// Drain request-scoped legacy SSE before withAuth closes its database client.
				return await boundMcpResponse(response);
			} finally {
				await handler.close();
			}
		});
	} catch (cause) {
		const failure =
			cause instanceof McpOperationError
				? cause.failure
				: isHttpError(cause)
					? httpFailure(cause.status)
					: unavailableFailure(true, false);
		const status = isHttpError(cause)
			? cause.status
			: failure.code === 'RATE_LIMITED'
				? 429
				: failure.code === 'RESPONSE_TOO_LARGE'
					? 413
					: 503;
		const options =
			status === 401 ? mcpChallenge(origin) : { status, headers: { 'Cache-Control': 'private, no-store' } };
		const headers = new Headers(options.headers);
		if (failure.retryAfterSeconds !== undefined) headers.set('Retry-After', String(failure.retryAfterSeconds));
		return json({ message: failureMessages[failure.code], failure }, { status, headers });
	}
}
