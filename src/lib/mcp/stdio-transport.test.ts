import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { expect, it, vi } from 'vitest';
import { ModuleStdioTransport } from '../../../scripts/mcp/transport.js';

it('caps an encoded stdio frame including its ID, escaped Unicode content and newline', async () => {
	const input = new PassThrough();
	const output = new PassThrough();
	const transport = new ModuleStdioTransport(input, output);
	const wire: Buffer[] = [];
	output.on('data', (chunk: Buffer) => wire.push(chunk));
	const data = { fictional: '' };
	const makeFrame = (id: string) => ({
		jsonrpc: '2.0' as const,
		id,
		result: { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
	});
	const fixed = Buffer.byteLength(JSON.stringify(makeFrame('"')) + '\n');
	const sampleCost = 8 + 6;
	data.fictional = '🌱"'.repeat(Math.floor((1_000_000 - fixed) / sampleCost));
	await transport.send(makeFrame('"'));
	expect(wire[0].byteLength).toBeLessThanOrEqual(1_000_000);
	expect(wire[0].byteLength).toBeGreaterThan(1_000_000 - sampleCost);
	expect(wire[0].at(-1)).toBe(10);
	await transport.send(makeFrame('"'.repeat(16)));
	expect(wire[1].byteLength).toBeLessThan(512);
	expect(JSON.parse(wire[1].toString())).toMatchObject({
		id: '"'.repeat(16),
		result: { isError: true, structuredContent: { error: { code: 'RESPONSE_TOO_LARGE' } } }
	});
});

it('rejects an oversized request ID before forwarding the framed stdio request', async () => {
	const input = new PassThrough();
	const output = new PassThrough();
	const transport = new ModuleStdioTransport(input, output);
	const received = vi.fn();
	transport.onmessage = received;
	await transport.start();
	try {
		const reply = once(output, 'data');
		input.write(JSON.stringify({ jsonrpc: '2.0', id: '🌱'.repeat(33), method: 'tools/list' }) + '\n');
		const [frame] = (await reply) as [Buffer];
		expect(JSON.parse(frame.toString())).toMatchObject({
			id: null,
			error: { code: -32600, data: { code: 'VALIDATION' } }
		});
		expect(received).not.toHaveBeenCalled();
	} finally {
		await transport.close();
	}
});
