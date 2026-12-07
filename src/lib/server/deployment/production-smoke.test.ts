import { describe, expect, it, vi } from 'vitest';
import { expectedProductionOrigin } from '../../../../scripts/production.js';
import { verifyProductionDeployment } from '../../../../scripts/production-smoke.js';

const sha = 'a'.repeat(40);
const settings = {
	COURSELY_PRODUCTION_ORIGIN: expectedProductionOrigin,
	COURSELY_CHECKED_SHA: sha,
	GITHUB_SHA: sha
};
const asset = () => new Response(null, { headers: { 'Content-Type': 'image/png' } });
const ready = (revision = sha) =>
	new Response(null, {
		status: 204,
		headers: { 'Cache-Control': 'no-store', 'X-Campus-Release-SHA': revision }
	});

const setup = () => ({ request: vi.fn<typeof fetch>(), pause: vi.fn(async () => {}), report: vi.fn() });

describe('Production post-deployment checks', () => {
	it('checks the static PNG and the dynamic release without forwarding credentials', async () => {
		const transport = setup();
		transport.request.mockResolvedValueOnce(asset()).mockResolvedValueOnce(ready());
		await verifyProductionDeployment(settings, transport);
		expect(transport.request.mock.calls).toEqual([
			[
				`${expectedProductionOrigin}/icons/campus-32.png`,
				{ method: 'HEAD', credentials: 'omit', redirect: 'manual', signal: expect.any(AbortSignal) }
			],
			[
				`${expectedProductionOrigin}/.well-known/campus-readiness`,
				{
					method: 'GET',
					credentials: 'omit',
					redirect: 'manual',
					signal: expect.any(AbortSignal),
					headers: { 'X-Campus-Release-SHA': sha }
				}
			]
		]);
		expect(transport.pause).not.toHaveBeenCalled();
		expect(transport.report).toHaveBeenLastCalledWith('Production HTTPS readiness checks passed.');
	});

	it.each([
		{ COURSELY_PRODUCTION_ORIGIN: undefined },
		{ COURSELY_PRODUCTION_ORIGIN: 'http://example.test' },
		{ COURSELY_PRODUCTION_ORIGIN: expectedProductionOrigin + '/wrong-path' },
		{ COURSELY_CHECKED_SHA: undefined },
		{ COURSELY_CHECKED_SHA: 'not-a-commit' },
		{ GITHUB_SHA: 'b'.repeat(40) },
		{ GITHUB_SHA: undefined }
	])('rejects invalid origin or release settings before making a request (%o)', async (override) => {
		const transport = setup();
		await expect(verifyProductionDeployment({ ...settings, ...override }, transport)).rejects.toThrow();
		expect(transport.request).not.toHaveBeenCalled();
	});

	it('recovers from a stale release and a transport timeout within the retry limit', async () => {
		const transport = setup();
		transport.request
			.mockResolvedValueOnce(asset())
			.mockResolvedValueOnce(new Response(null, { status: 404 }))
			.mockRejectedValueOnce(new DOMException('Fictional timeout', 'TimeoutError'))
			.mockResolvedValueOnce(ready());
		await verifyProductionDeployment(settings, transport);
		expect(transport.request).toHaveBeenCalledTimes(4);
		expect(transport.pause.mock.calls).toEqual([[1000], [2000]]);
	});

	it('fails the readiness stage after three attempts without logging the response body', async () => {
		const transport = setup();
		transport.request
			.mockImplementation(async () => new Response('Fictional upstream error detail', { status: 503 }))
			.mockResolvedValueOnce(asset());
		await expect(verifyProductionDeployment(settings, transport)).rejects.toThrow('database readiness');
		expect(transport.request).toHaveBeenCalledTimes(4);
		expect(transport.pause).toHaveBeenCalledTimes(2);
		expect(transport.report.mock.calls.flat().join(' ')).not.toContain('Fictional upstream error detail');
	});

	it.each([
		['static asset', () => new Response(null, { status: 302, headers: { Location: 'https://other.example' } }), 1],
		['static asset', () => new Response(null, { headers: { 'Content-Type': 'text/html' } }), 1],
		['database readiness', () => ready('b'.repeat(40)), 2],
		['database readiness', () => new Response(null, { status: 204, headers: { 'X-Campus-Release-SHA': sha } }), 2]
	] as const)('rejects an unexpected %s response immediately', async (stage, response, check) => {
		const transport = setup();
		if (check === 2) transport.request.mockResolvedValueOnce(asset());
		transport.request.mockResolvedValueOnce(response());
		await expect(verifyProductionDeployment(settings, transport)).rejects.toThrow(stage);
		expect(transport.request).toHaveBeenCalledTimes(check);
		expect(transport.pause).not.toHaveBeenCalled();
	});
});
