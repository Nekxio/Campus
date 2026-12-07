import { createClient } from '@libsql/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../../../routes/.well-known/campus-readiness/+server.js';
import { deploymentReadinessPath, releaseShaHeader } from '../../deployment-readiness.js';
import { createDatabase } from '../db/index.js';
import { withPublicDatabase } from '../teaching/public-database.js';

const binding = vi.hoisted(() => ({ CAMPUS_RELEASE_SHA: 'a'.repeat(40), ORIGIN: 'https://campus.example.test' }));
vi.mock('$app/env/private', () => binding);
vi.mock('../teaching/public-database.js', () => ({ withPublicDatabase: vi.fn() }));

const releaseSha = binding.CAMPUS_RELEASE_SHA;
const origin = binding.ORIGIN;
const check = (sha?: string, requestOrigin = origin) => {
	const url = new URL(deploymentReadinessPath, requestOrigin);
	const request = new Request(url, { headers: sha ? { [releaseShaHeader]: sha } : undefined });
	return GET({ url, request } as Parameters<typeof GET>[0]);
};

describe('Production readiness endpoint', () => {
	beforeEach(() => {
		vi.mocked(withPublicDatabase).mockReset();
		binding.CAMPUS_RELEASE_SHA = releaseSha;
		binding.ORIGIN = origin;
	});

	it.each([
		[undefined, origin],
		['b'.repeat(40), origin],
		[releaseSha, 'https://preview.example.test'],
		[releaseSha, 'http://campus.example.test']
	])('skips database reads when the origin or SHA differs', async (sha, requestOrigin) => {
		const response = await check(sha, requestOrigin);
		expect(response.status).toBe(404);
		expect(response.body).toBeNull();
		expect(response.headers.has(releaseShaHeader)).toBe(false);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(withPublicDatabase).not.toHaveBeenCalled();
	});

	it('keeps readiness disabled without the deployment binding', async () => {
		binding.CAMPUS_RELEASE_SHA = '';
		expect((await check()).status).toBe(404);
		expect(withPublicDatabase).not.toHaveBeenCalled();
	});

	it('confirms the release against the publication schema without reading fictional records', async () => {
		const client = createClient({ url: 'file::memory:' });
		try {
			await client.execute('create table module_publication (snapshot text)');
			await client.execute("insert into module_publication values ('fictional text outside the publication format')");
			vi.mocked(withPublicDatabase).mockImplementation(async (operation) => {
				const rows = await operation(createDatabase(client));
				expect(rows).toEqual([]);
				return rows;
			});
			const response = await check(releaseSha);
			expect(response.status).toBe(204);
			expect(response.body).toBeNull();
			expect(response.headers.get(releaseShaHeader)).toBe(releaseSha);
			expect(response.headers.get('cache-control')).toBe('no-store');
			expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
			expect(response.headers.has('set-cookie')).toBe(false);
			expect(withPublicDatabase).toHaveBeenCalledOnce();
			expect((await client.execute('select count(*) as count from module_publication')).rows[0].count).toBe(1);
		} finally {
			client.close();
		}
	});

	it('returns an empty 503 for an unavailable publication schema', async () => {
		const client = createClient({ url: 'file::memory:' });
		try {
			vi.mocked(withPublicDatabase).mockImplementation(async (operation) => operation(createDatabase(client)));
			const response = await check(releaseSha);
			expect(response.status).toBe(503);
			expect(response.body).toBeNull();
			expect(response.headers.has(releaseShaHeader)).toBe(false);
			expect(response.headers.get('cache-control')).toBe('no-store');
		} finally {
			client.close();
		}
	});
});
