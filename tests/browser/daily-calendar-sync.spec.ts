import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import { activate } from './support/auth.js';

const notice = (page: Page) => page.getByText('Le calendrier de l’école a changé.', { exact: false });
const openEditor = (page: Page) =>
	page.getByRole('main').getByRole('link', { name: 'Créer un module', exact: true }).first().click();

const setVisible = (page: Page, visible: boolean) =>
	page.evaluate((value) => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, value: value ? 'visible' : 'hidden' });
		document.dispatchEvent(new Event('visibilitychange'));
	}, visible);

test('the automatic calendar check is shared across teaching pages and resets at Paris midnight', async ({
	app,
	context,
	page
}) => {
	await page.clock.setFixedTime(new Date('2026-10-17T21:59:59Z'));
	let checks = 0;
	await context.route('**/api/teaching/calendar', async (route) => {
		expect(route.request().postDataJSON()).toEqual({ action: 'sync', manual: false });
		checks += 1;
		await route.fulfill({ json: { changed: true } });
	});

	await activate(page, app);
	await expect(notice(page)).toBeVisible();
	expect(checks).toBe(1);

	await openEditor(page);
	await expect(page).toHaveURL(/\/enseignant\/modules\//);
	await expect(notice(page)).toBeVisible();
	expect(checks).toBe(1);

	await page.goto(app.origin + '/', { waitUntil: 'networkidle' });
	await setVisible(page, false);
	await setVisible(page, true);
	expect(checks).toBe(1);

	await page.clock.setFixedTime(new Date('2026-10-17T22:00:00Z'));
	await setVisible(page, false);
	await setVisible(page, true);
	await expect(notice(page)).toBeVisible();
	expect(checks).toBe(2);

	const signOut = await context.request.post(app.origin + '/api/auth/sign-out', {
		headers: { Origin: app.origin },
		data: {}
	});
	expect(signOut.ok()).toBe(true);
	await page.goto(app.origin + '/connexion');
	await page.getByRole('button', { name: 'Me connecter', exact: true }).click();
	await expect(page).toHaveURL(app.origin + '/');
	await expect(notice(page)).toBeVisible();
	expect(checks).toBe(3);

	const secondTab = await context.newPage();
	await secondTab.clock.setFixedTime(new Date('2026-10-17T22:00:00Z'));
	await secondTab.goto(app.origin + '/');
	await expect(notice(secondTab)).toBeVisible();
	expect(checks).toBe(4);
});

test('a calendar check survives remount and gets a single visible retry after a transport failure', async ({
	app,
	page
}) => {
	await page.clock.install();
	const firstCheck = Promise.withResolvers<void>();
	let checks = 0;
	await page.route('**/api/teaching/calendar', async (route) => {
		checks += 1;
		if (checks === 1) {
			await firstCheck.promise;
			await route.abort();
			return;
		}
		await route.fulfill({ json: { changed: true } });
	});
	await activate(page, app);
	await expect.poll(() => checks).toBe(1);

	await openEditor(page);
	await expect(page).toHaveURL(/\/enseignant\/modules\//);
	await setVisible(page, false);
	await setVisible(page, true);
	expect(checks).toBe(1);

	const failed = page.waitForEvent('requestfailed', {
		predicate: (request) => request.url().endsWith('/api/teaching/calendar')
	});
	firstCheck.resolve();
	await failed;
	await page.clock.runFor(1_000);
	await setVisible(page, false);
	await page.clock.fastForward(31_000);
	expect(checks).toBe(1);

	await setVisible(page, true);
	await expect(notice(page)).toBeVisible();
	expect(checks).toBe(2);

	await page.clock.fastForward(60_000);
	await setVisible(page, false);
	await setVisible(page, true);
	expect(checks).toBe(2);
});
