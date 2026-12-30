import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import type { NativeQuizFixture } from '../../src/lib/server/db/testing/quiz-fixtures.js';

async function expectPreview(page: Page, path: string, origin: string) {
	const image = page.locator('meta[property="og:image"]');
	const expected = origin + path;
	await expect(image).toHaveAttribute('content', expected);
	await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', expected);
	await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute('content', /Campus/);
	const response = await page.request.get(expected);
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toContain('image/png');
	const png = await response.body();
	expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
}

test.describe('student link previews', () => {
	test.use({ javaScriptEnabled: false });
	test('published pages serve the preview in the original document', async ({ page, app }) => {
		const robots = await page.request.get(app.origin + '/robots.txt');
		expect(robots.status()).toBe(200);
		expect(await robots.text()).toMatch(
			/User-agent: \*\s+Disallow: \/\s+Content-Signal: search=no, ai-input=no, ai-train=no/
		);
		const title = page.locator('meta[property="og:title"]');
		const description = page.locator('meta[property="og:description"]');
		const url = page.locator('meta[property="og:url"]');
		const quiz = await app.call<NativeQuizFixture>('native-quiz-ui');
		for (const [path, name] of [
			[`/classes/${app.ids.currentClass}`, 'directory'],
			[`/modules/${app.ids.publicationContext}`, 'course'],
			[`/modules/${quiz.contextId}/quiz/${quiz.runId}`, 'quiz']
		]) {
			const response = await page.goto(app.origin + path + '?from=fictional#fragment');
			expect(response?.status()).toBe(200);
			expect(response?.headers()['x-robots-tag']).toBe('noindex, nofollow');
			expect(response?.headers()['cache-control']).toContain('no-store');
			const head = (await response!.text()).split('</head>')[0];
			expect(head).toContain(app.origin + '/share/' + name + '.png');
			await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
			await expectPreview(page, '/share/' + name + '.png', app.origin);
			if (name === 'quiz') {
				await expect(title).toHaveAttribute('content', 'Quiz · Campus');
				await expect(url).toHaveCount(0);
			} else {
				await expect(title).toHaveAttribute('content', await page.title());
				await expect(url).toHaveAttribute('content', app.origin + path);
			}
			const pageDescription = await page.locator('meta[name="description"]').getAttribute('content');
			expect(pageDescription).toBeTruthy();
			await expect(description).toHaveAttribute('content', pageDescription!);
		}
	});
});

test('sharing never carries private workspace context', async ({ page, app }) => {
	const title = page.locator('meta[property="og:title"]');
	const description = page.locator('meta[property="og:description"]');
	const url = page.locator('meta[property="og:url"]');
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}`);
	await expect(title).toHaveCount(1);
	await expect(title).toHaveAttribute('content', 'Campus');
	await expect(description).toHaveAttribute('content', 'Préparer, évaluer et partager les cours avec Campus.');
	await expect(page.locator('meta[name="description"]')).toHaveCount(1);
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

	await expectPreview(page, '/campus-og.png', app.origin);
	await expect(url).toHaveCount(0);
	for (const selector of ['link[rel="icon"][type="image/svg+xml"]', 'link[rel="apple-touch-icon"]']) {
		const icon = await page.locator(selector).getAttribute('href');
		const asset = await page.evaluate(async (href) => {
			const response = await fetch(href);
			return { ok: response.ok, type: response.headers.get('content-type') };
		}, icon!);
		expect(asset.ok).toBe(true);
		expect(asset.type).toMatch(/^image\/(svg\+xml|png)/);
	}
});
