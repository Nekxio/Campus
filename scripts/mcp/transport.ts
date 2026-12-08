import type { Readable, Writable } from 'node:stream';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { JSONRPCError, JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';
import {
	failureMessages,
	isMcpRequestId,
	responseTooLarge,
	toolFailure,
	validationFailure
} from '../../src/lib/mcp/failure.js';
import { localMcpResponseBytes } from '../../src/lib/mcp/limits.js';

type StdioMessage = JSONRPCMessage | (Omit<JSONRPCError, 'id'> & { id: string | number | null });
const serializeFrame = (message: StdioMessage) => JSON.stringify(message) + '\n';

export class ModuleStdioTransport extends StdioServerTransport {
	private closed = false;
	private readonly end = () => {
		void this.close().catch((cause) => this.onerror?.(cause));
	};

	constructor(
		private readonly input: Readable = process.stdin,
		private readonly output: Writable = process.stdout
	) {
		super(input, output, { maxBufferSize: localMcpResponseBytes });
	}

	override start(): Promise<void> {
		const receive = this.onmessage;
		this.onmessage = (message) => {
			if ('method' in message && 'id' in message && !isMcpRequestId(message.id)) {
				void this.send({
					jsonrpc: '2.0',
					id: null,
					error: { code: -32600, message: 'Identifiant MCP invalide.', data: validationFailure }
				}).catch((cause) => this.onerror?.(cause));
				return;
			}
			receive?.(message);
		};
		this.input.once('end', this.end);
		this.input.once('close', this.end);
		return super.start();
	}

	override async close(): Promise<void> {
		if (this.closed) return;
		this.closed = true;
		this.input.off('end', this.end);
		this.input.off('close', this.end);
		await super.close();
	}

	override send(message: StdioMessage): Promise<void> {
		// The SDK generates its own input validation errors before the tool handler runs.
		if ('result' in message && message.result.isError === true && !message.result.structuredContent)
			message = { ...message, result: toolFailure(validationFailure) };
		let frame = serializeFrame(message);
		if (Buffer.byteLength(frame) > localMcpResponseBytes) {
			const id = 'id' in message && isMcpRequestId(message.id) ? message.id : null;
			frame = serializeFrame(
				'result' in message && id !== null && Array.isArray(message.result.content)
					? { jsonrpc: '2.0', id, result: toolFailure(responseTooLarge) }
					: {
							jsonrpc: '2.0',
							id,
							error: { code: -32603, message: failureMessages.RESPONSE_TOO_LARGE, data: responseTooLarge }
						}
			);
		}
		return new Promise((resolve, reject) => this.output.write(frame, (cause) => (cause ? reject(cause) : resolve())));
	}
}
