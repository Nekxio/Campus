import { openModulePages, closeModulePages } from './support/module-navigation.js';
import type { Locator, Page } from '@playwright/test';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';

const labels = ['Vue d’ensemble', 'Préparer', 'Quiz', 'Barème', 'Notation', 'Partage'];
const navigation = (page: Page) => page.getByRole('navigation', { name: 'Pages du module', exact: true });
const breadcrumb = (page: Page) => page.getByRole('navigation', { name: 'Fil d’Ariane du module', exact: true });
const chooseSection = async (page: Page, section: string, label: string) => {
	const select = page.getByLabel('Section du module', { exact: true });
	if (await select.isVisible()) await select.selectOption(section);
	else await page.getByRole('tab', { name: label, exact: false }).click();
};
const expectCurrent = async (page: Page, label: string) => {
	const trigger = page.getByRole('button', { name: 'Changer de page du module', exact: true });
	await expect(async () => {
		if (await trigger.isVisible()) await expect(trigger).toContainText(label);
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

test('module planning links stay unavailable until a pending save completes', async ({ page, app }) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}`);
	await readyModuleEditor(page);
	await page.getByLabel('Nom du module', { exact: true }).fill('Fictional pending module save');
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
		await page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first().click();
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
	await page
		.getByLabel('Nom du module', { exact: true })
		.fill('A very long fictional module title for checking the complete navigation on narrow phones');
	await page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first().click();
	await expect(page.getByRole('status').filter({ hasText: 'Enregistré' })).toBeVisible();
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
	await (await openModulePages(page)).getByRole('link', { name: 'Partage', exact: true }).focus();
	await page.keyboard.press('Enter');
	await expectCurrent(page, 'Partage');
});
