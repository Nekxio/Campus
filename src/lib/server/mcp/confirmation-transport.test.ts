import { createClient, type Client } from '@libsql/client';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApprovalError, approvalChallengeSchema, approvalConfirmationSchema } from '../../mcp/confirmation.js';
import { createDatabase, type Database } from '../db/index.js';
import { affected, projectApprovalImpact } from './approval-impact.js';
import { withApproval } from './confirmation.js';
import { readRemoteApproval, remoteApprovalOptions, remoteApprovalResult } from './confirmation-transport.js';

let client: Client;
let db: Database;
const name = 'fictional_delete';
const mutation = vi.fn(async () => {});

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	mutation.mockClear();
});
afterEach(() => client.close());

const request = async ({ modern = true, capabilities = {}, args = {}, resume = {} } = {}) => {
	const handler = createMcpHandler(
		() => {
			const server = new McpServer({ name: 'fictional-server', version: '1' }, remoteApprovalOptions(db));
			server.registerTool(
				name,
				{
					inputSchema: z.strictObject({
						id: z.string().default('fictional'),
						confirmation: approvalConfirmationSchema.optional()
					})
				},
				async ({ confirmation, ...input }, context) => {
					try {
						await withApproval(
							db,
							{
								teacherId: 'fictional-teacher',
								authority: { kind: 'oauth', clientId: 'fictional-client', id: 'fictional-grant' },
								rights: ['fictional:write'],
								action: name,
								arguments: input
							},
							readRemoteApproval(context, confirmation),
							(guard) =>
								db.transaction(async (tx) => {
									if (await guard.completed(tx)) return;
									await guard.check(tx, () =>
										projectApprovalImpact({
											operation: name,
											subject: { id: input.id, name: 'Support fictif' },
											question: 'ce retrait',
											command: input,
											evidence: { revision: 1 },
											items: [affected('resource', input.id, 'Support fictif', 'lien supprimé')]
										})
									);
									await mutation();
								})
						);
						return { content: [], structuredContent: { saved: true } };
					} catch (cause) {
						if (!(cause instanceof ApprovalError)) throw cause;
						return remoteApprovalResult(cause, context);
					}
				}
			);
			return server;
		},
		{ legacy: 'stateless', responseMode: 'json', keepAliveMs: 0 }
	);
	try {
		const response = await handler.fetch(
			new Request('https://fictional.example.test/mcp', {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					accept: 'application/json, text/event-stream',
					...(modern
						? {
								'mcp-protocol-version': '2026-07-28',
								'mcp-method': 'tools/call',
								'mcp-name': name
							}
						: {})
				},
				body: JSON.stringify({
					jsonrpc: '2.0',
					id: 42,
					method: 'tools/call',
					params: {
						name,
						arguments: args,
						...resume,
						...(modern
							? {
									_meta: {
										'io.modelcontextprotocol/protocolVersion': '2026-07-28',
										'io.modelcontextprotocol/clientInfo': { name: 'fictional-client', version: '1' },
										'io.modelcontextprotocol/clientCapabilities': capabilities
									}
								}
							: {})
					}
				})
			})
		);
		const text = await response.text();
		const json = response.headers.get('content-type')?.includes('text/event-stream')
			? text.match(/^data: (.+)$/m)?.[1]
			: text;
		return JSON.parse(json ?? '{}');
	} finally {
		await handler.close();
	}
};

it('round trips modern requestState and bare inputResponses across two actual SDK instances', async () => {
	const capabilities = { elicitation: { form: {} } };
	const first = await request({ capabilities });
	expect(first).toMatchObject({
		result: {
			resultType: 'input_required',
			requestState: expect.stringMatching(/^[a-f0-9]{64}$/),
			inputRequests: {
				'campus-approval': {
					method: 'elicitation/create',
					params: {
						message: expect.stringContaining('Support fictif'),
						requestedSchema: { properties: { answer: { enum: ['Oui', 'Non', 'Autre'] } } }
					}
				}
			}
		}
	});
	expect(mutation).not.toHaveBeenCalled();
	const requestState = first.result.requestState as string;
	const yes = { 'campus-approval': { action: 'accept', content: { answer: 'Oui' } } };
	expect(await request({ capabilities, resume: { requestState: 'f'.repeat(64), inputResponses: yes } })).toMatchObject({
		error: { code: -32602 }
	});
	expect(
		await request({ capabilities, args: { id: 'changed-target' }, resume: { requestState, inputResponses: yes } })
	).toMatchObject({ result: { structuredContent: { error: { code: 'APPROVAL_INVALID' } } } });
	expect(mutation).not.toHaveBeenCalled();
	const resume = () => request({ capabilities, resume: { requestState, inputResponses: yes } });
	const accepted = await resume();
	expect(accepted).toMatchObject({ result: { structuredContent: { saved: true } } });
	expect(await resume()).toEqual(accepted);
	expect(mutation).toHaveBeenCalledTimes(1);
});

it.each([true, false])('uses a bounded written fallback without a form capability (modern %s)', async (modern) => {
	const first = await request({ modern, capabilities: { elicitation: { url: {} } } });
	expect(first).toMatchObject({
		result: { isError: true, structuredContent: { error: { code: 'APPROVAL_REQUIRED' } } }
	});
	const review = approvalChallengeSchema.parse(first.result.structuredContent.review);
	expect(review.question).toContain('Support fictif');
	expect(first.result.content[0].text).toContain(
		review.question + '\n\nPrésentez cette question à l’enseignant et attendez son choix écrit.'
	);
	expect(first.result.content[0].text).toContain('confirmation.challenge=' + review.challenge);
	expect(
		await request({ modern, args: { confirmation: { challenge: review.challenge, answer: 'autre' } } })
	).toMatchObject({ result: { structuredContent: { error: { code: 'APPROVAL_CANCELLED' } } } });
	expect(
		await request({ modern, args: { confirmation: { challenge: review.challenge, answer: 'oui' } } })
	).toMatchObject({ result: { structuredContent: { error: { code: 'APPROVAL_INVALID' } } } });
	expect(mutation).not.toHaveBeenCalled();
});
