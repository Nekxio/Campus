import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';
import { toolFailure, validationFailure } from '../../src/lib/mcp/failure.js';

export class ModuleStdioTransport extends StdioServerTransport {
	override send(message: JSONRPCMessage): Promise<void> {
		// The SDK generates its own input validation errors before the tool handler runs.
		if ('result' in message && message.result.isError === true && !message.result.structuredContent)
			return super.send({ ...message, result: toolFailure(validationFailure) });
		return super.send(message);
	}
}
