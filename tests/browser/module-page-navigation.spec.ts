import { openModulePages, closeModulePages } from './support/module-navigation.js';
import type { Locator, Page, Request } from '@playwright/test';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionReceipt } from './support/form-actions.js';

const labels = ['Vue d’ensemble', 'Préparer', 'Quiz', 'Barème', 'Notation', 'Partage'];
const navigation = (page: Page) => page.getByRole('navigation', { name: 'Pages du cours', exact: true });
const breadcrumb = (page: Page) => page.getByRole('navigation', { name: 'Fil d’Ariane du module', exact: true });
const chooseSection = async (page: Page, section: string, label: string) => {
	const select = page.getByLabel('Section du cours', { exact: true });
	if (await select.isVisible()) await select.selectOption(section);
	else await page.getByRole('tab', { name: label, exact: false }).click();
};
const expectCurrent = async (page: Page, label: string) => {
	const trigger = page.getByRole('button', { name: `Pages du cours · ${label}`, exact: true });
	await expect(async () => {
		if (await trigger.isVisible()) await expect(trigger).toHaveText('Pages du cours');
		await openModulePages(page);
		await expect(navigation(page)).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 30000 });
	await expect((await openModulePages(page)).getByRole('link')).toHaveText(labels);
	await expect(navigation(page).locator('[aria-current="page"]')).toHaveCount(1);
	await expect((await openModulePages(page)).getByRole('link', { name: label, exact: true })).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(breadcrumb(page)).toHaveCount(0);
	await closeModulePages(page);
};
const saveTitle = async (page: Page, name: string, manual = false) => {
	const endpoint = new URL('?/saveModule', page.url()).href;
	const saved = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url() === endpoint
	);
	await page.getByLabel('Nom du cours', { exact: true }).fill(name);
	if (manual) await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
	const response = await saved;
	expect(response.status()).toBe(200);
	expect(await readFormActionReceipt(response)).toMatchObject({ title: name });
	await expect(page.locator('#module-form')).toHaveAttribute('aria-busy', 'false');
	await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
};
const expectScope = (url: URL, scope: Record<string, string>) => {
	for (const [name, value] of Object.entries(scope)) expect(url.searchParams.get(name)).toBe(value);
};
const expectTouchTarget = async (link: Locator) => {
	const bounds = await link.boundingBox();
	expect(bounds).not.toBeNull();
	expect(bounds!.width).toBeGreaterThanOrEqual(44);
	expect(bounds!.height).toBeGreaterThanOrEqual(44);
};

test('module page links distinguish the parent and retain scope through every child round trip', async ({
	page,
	app
}, info) => {
	test.setTimeout(120000);
	await activate(page, app);
	const scope = {
		classe: app.ids.currentClass,
		contexte: app.ids.publicationContext,
		section: 'planning'
	};
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}?${new URLSearchParams(scope)}`);
	await readyModuleEditor(page);
	await chooseSection(page, 'planning', 'Classe et planning');
	await expectCurrent(page, 'Préparer');
	await expect(page.getByRole('button', { name: 'Actions du module', exact: true })).toHaveCount(0);
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({
		path: info.outputPath('module-page-module.png'),
		fullPage: true,
		animations: 'disabled'
	});
	const writes: string[] = [];
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (!path.startsWith('/api/teaching/') || request.method() === 'GET') return;
		// The existing teacher shell runs automatic calendar synchronization on each mount.
		if (
			path === '/api/teaching/calendar' &&
			request.method() === 'POST' &&
			request.postData() === JSON.stringify({ action: 'sync', manual: false })
		)
			return;
		writes.push(request.method() + ' ' + path);
	});
	for (const [label, name] of [
		['Quiz', 'quiz'],
		['Barème', 'rubric'],
		['Notation', 'grading'],
		['Partage', 'publication']
	]) {
		const destination = (await openModulePages(page)).getByRole('link', {
			name: label,
			exact: true
		});
		await destination.focus();
		await page.keyboard.press('Enter');
		await expectCurrent(page, label);
		await page.reload();
		await expectCurrent(page, label);
		await page.evaluate(() => document.fonts.ready);
		await page.screenshot({
			path: info.outputPath(`module-page-${name}.png`),
			fullPage: true,
			animations: 'disabled'
		});
		const back = (await openModulePages(page)).getByRole('link', { name: 'Préparer', exact: true });
		await expect(back).toBeVisible();
		const target = new URL((await back.getAttribute('href'))!, app.origin);
		expect(target.pathname).toBe(`/enseignant/modules/${app.ids.publicationModule}`);
		expectScope(target, scope);
		await back.click();
		await expectCurrent(page, 'Préparer');
		expectScope(new URL(page.url()), scope);
		await expect(page.getByRole('tabpanel', { name: 'Classe et planning', exact: false })).toBeVisible();
	}
	await page.goto(
		`${app.origin}/enseignant/notation?module=${app.ids.publicationModule}&contexte=${app.ids.publicationContext}&section=unknown`
	);
	await expectCurrent(page, 'Notation');
	expect(new URL(page.url()).searchParams.has('section')).toBe(false);
	expect(writes).toEqual([]);
});

test('rubric opens on the acknowledged course revision after direct, hovered and cancelled navigation', async ({
	page,
	app,
	isMobile
}) => {
	test.skip(isMobile, 'Requires a pointer to preload the rubric by hovering.');
	await activate(page, app);
	const path = `${app.origin}/enseignant/modules/${app.ids.module}`;
	const title = page.getByLabel('Nom du cours', { exact: true });
	const rubric = navigation(page).getByRole('link', { name: 'Barème', exact: true });
	const requests: Request[] = [];
	page.on('request', (request) => {
		if (request.method() === 'GET' && request.url().split('?')[0] === path + '/bareme/__data.json')
			requests.push(request);
	});
	const expectRubricData = async (target: URL, expected: string) => {
		await expect.poll(() => requests.length).toBe(1);
		const request = requests.shift()!;
		expectScope(new URL(request.url()), Object.fromEntries(target.searchParams));
		const response = await request.response();
		expect(response?.status()).toBe(200);
		expect(await response!.text()).toContain(expected);
	};
	for (const entry of ['direct', 'hover', 'cancel']) {
		await test.step(entry, async () => {
			// Start each gesture with a fresh router and the pointer outside the course links.
			await page.mouse.move(0, 0);
			await page.goto(path);
			await expect(page.locator('#module-form')).toHaveAttribute('data-enhanced', 'true');
			await readyModuleEditor(page);
			await page.mouse.move(0, 0);
			await expect(rubric).toHaveAttribute('href', /\/bareme\?/);
			const target = new URL((await rubric.getAttribute('href'))!, app.origin);
			const editor = page.url();
			const previous = await title.inputValue();
			expect(await rubric.evaluate((link) => link.matches(':hover'))).toBe(false);
			expect(
				requests.map((request) => request.url()),
				'Unexpected early rubric preload'
			).toEqual([]);
			if (entry !== 'direct') {
				await rubric.hover();
				expect(await rubric.evaluate((link) => link.matches(':hover'))).toBe(true);
				await expectRubricData(target, previous);
				await expect(page).toHaveURL(editor);
				await page.mouse.move(0, 0);
			}
			if (entry === 'cancel') {
				await title.fill('');
				await rubric.click();
				const dialog = page.getByRole('alertdialog');
				await expect(dialog).toBeVisible();
				await dialog.getByRole('button', { name: 'Continuer à modifier', exact: true }).click();
				await expect(dialog).toBeHidden();
				await expect(page).toHaveURL(editor);
				await expect(title).toHaveValue('');
				await page.mouse.move(0, 0);
			}
			const name = 'Projet ' + entry;
			await saveTitle(page, name);
			await expect(rubric).toHaveAttribute('href', /\/bareme\?/);
			expect(
				requests.map((request) => request.url()),
				'Unexpected GET before keyboard navigation'
			).toEqual([]);
			await rubric.press('Enter');
			await expect(page).toHaveURL(target.href);
			await expect(page.getByRole('heading', { name: 'Barème', exact: true })).toBeVisible();
			const displayed = page.locator('.module-page-navigation').getByText(name, { exact: true });
			expect(await displayed.isVisible(), `Expected ${name} on first rubric display`).toBe(true);
			await expectRubricData(target, name);
			await expect(page.getByRole('link', { name: /^Projet\b/ })).toHaveAttribute(
				'href',
				'#section-' + app.ids.project
			);
			await page.reload();
			await expect(displayed).toBeVisible();
			await navigation(page).getByRole('link', { name: 'Préparer', exact: true }).press('Enter');
			await expect(title).toHaveValue(name);
		});
	}
});

test('module planning links stay unavailable until a pending save completes', async ({ page, app }) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}`);
	await readyModuleEditor(page);
	await page.getByLabel('Nom du cours', { exact: true }).fill('Fictional pending module save');
	await chooseSection(page, 'planning', 'Classe et planning');
	const deadlines = page.getByRole('link', {
		name: 'Régler les échéances des évaluations',
		exact: true
	});
	await expect(deadlines).toHaveAttribute('href', /\/bareme\?/);
	let releaseResponse = () => {};
	const responseGate = new Promise<void>((resolve) => {
		releaseResponse = resolve;
	});
	let intercepted = false;
	await page.route(`${app.origin}/enseignant/modules/${app.ids.module}?/saveModule`, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		intercepted = true;
		await responseGate;
		await route.continue();
	});
	try {
		await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
		await expect.poll(() => intercepted).toBe(true);
		await expect(deadlines).toHaveAttribute('aria-disabled', 'true');
		await expect(deadlines).toHaveAttribute('tabindex', '-1');
		expect(await deadlines.getAttribute('href')).toBeNull();
		await deadlines.press('Enter');
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/enseignant/modules/${app.ids.module}(?:\\?|$)`));
	} finally {
		releaseResponse();
	}
	await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
	await expect(deadlines).toHaveAttribute('href', /\/bareme\?/);
	await expect(deadlines).not.toHaveAttribute('tabindex', '-1');
});

test('published page is a direct secure new-tab action and is absent for an unpublished module', async ({
	page,
	app
}) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}`);
	await readyModuleEditor(page);
	await expect(page.getByRole('link', { name: /Voir la page publiée/ })).toHaveCount(0);
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.publicationModule}?contexte=${app.ids.publicationContext}`
	);
	await readyModuleEditor(page);
	const published = page.getByRole('link', { name: /Voir la page publiée/ });
	await expect(published).toHaveCount(1);
	await expect(published).toHaveAttribute('href', `/modules/${app.ids.publicationContext}`);
	await expect(published).toHaveAttribute('target', '_blank');
	await expect(published).toHaveAttribute('rel', 'noopener noreferrer');
	await expect(published).toHaveAccessibleName(/nouvel onglet/);
	const popup = page.waitForEvent('popup');
	await published.click();
	const studentPage = await popup;
	await expect(studentPage).toHaveURL(`${app.origin}/modules/${app.ids.publicationContext}`);
	await studentPage.close();
});

test('the narrow module selector keeps keyboard destinations usable with a long title', async ({ page, app }) => {
	await activate(page, app);
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.publicationModule}?contexte=${app.ids.publicationContext}`
	);
	await readyModuleEditor(page);
	const title = 'A very long fictional module title for checking the complete navigation on narrow phones';
	await saveTitle(page, title, true);
	await expect(page.locator('.editor-save-bar [role="status"]')).toHaveText(
		'Toutes les modifications sont enregistrées.'
	);
	await page.setViewportSize({ width: 320, height: 844 });
	await expectCurrent(page, 'Préparer');
	await openModulePages(page);
	const geometry = await navigation(page).evaluate((node) => {
		const nav = node.getBoundingClientRect();
		const links = [...node.querySelectorAll('a')].map((link) => {
			const rect = link.getBoundingClientRect();
			return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
		});
		return {
			overflow: document.documentElement.scrollWidth - innerWidth,
			scroll: node.scrollWidth - node.clientWidth,
			contained: links.every(
				(link) =>
					link.left >= nav.left - 1 &&
					link.right <= nav.right + 1 &&
					link.top >= nav.top - 1 &&
					link.bottom <= nav.bottom + 1
			)
		};
	});
	expect(geometry.overflow).toBeLessThanOrEqual(1);
	expect(geometry.scroll).toBeLessThanOrEqual(1);
	expect(geometry.contained).toBe(true);
	for (const link of await (await openModulePages(page)).getByRole('link').all()) await expectTouchTarget(link);
	const sheet = page.getByRole('dialog', { name: 'Pages du cours', exact: true });
	const share = sheet.getByRole('link', { name: 'Partage', exact: true });
	const target = new URL((await share.getAttribute('href'))!, app.origin);
	await share.press('Enter');
	await expect(page).toHaveURL(target.href);
	await expect(sheet).toBeHidden();
	const trigger = page.getByRole('button', { name: 'Pages du cours · Partage', exact: true });
	await expect(trigger).toBeVisible();
	await expect(trigger).toHaveText('Pages du cours', { useInnerText: true });
	await expect(page.locator('.module-page-navigation').getByText(title, { exact: true })).toBeVisible();
	await trigger.press('Enter');
	await expect(sheet.getByRole('link').first()).toBeFocused();
	await expect(sheet.getByRole('navigation', { name: 'Pages du cours', exact: true })).toBeVisible();
	await expect(sheet.getByRole('link')).toHaveText(labels);
	await expect(sheet.locator('[aria-current="page"]')).toHaveCount(1);
	await expect(share).toHaveAttribute('aria-current', 'page');
	await expect(breadcrumb(page)).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();
	await expect(trigger).toBeFocused();
});
