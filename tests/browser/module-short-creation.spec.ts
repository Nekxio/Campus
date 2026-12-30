import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionCommand } from './support/form-actions.js';

const notCreated = 'Modifications non enregistrées.';
const saveStatus = (page: Page) => page.locator('.editor-save-bar').getByRole('status');

const confirmCreation = async (page: Page, submit: Locator) => {
	await expect(page.getByRole('button', { name: 'Créer le cours', exact: true })).toHaveCount(1);
	const endpoint = '/enseignant/modules/nouveau?/createModule';
	const release = Promise.withResolvers<void>();
	await page.route(
		(url) => url.pathname + url.search === endpoint,
		async (route) => {
			await release.promise;
			await route.continue();
		},
		{ times: 1 }
	);
	await submit.focus();
	await expect(submit).toBeFocused();
	const posted = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith(endpoint));
	await page.keyboard.press('Enter');
	const request = await posted;
	try {
		await expect(saveStatus(page)).toHaveText('Enregistrement…');
	} finally {
		release.resolve();
	}
	expect((await request.response())?.status()).toBe(200);
};

const readyNavigation = async (page: Page) => {
	const mobile = (page.viewportSize()?.width ?? 1440) < 768;
	await expect(async () => {
		await page
			.getByRole('button', {
				name: mobile ? 'Ouvrir la navigation' : 'Choisir le thème',
				exact: true
			})
			.click();
		await expect(
			mobile
				? page
						.getByRole('navigation', { name: 'Navigation principale', exact: true })
						.getByRole('link', { name: 'Notation', exact: true })
				: page.getByRole('menuitemradio', { name: 'Thème système', exact: true })
		).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 60000 });
	await page.keyboard.press('Escape');
	if (mobile) await expect(page.locator('[data-slot="sheet-overlay"]')).toHaveCount(0);
};

const openSection = async (page: Page, value: string, label: string) => {
	const select = page.getByLabel('Section du cours', { exact: true });
	if (await select.isVisible()) await select.selectOption(value);
	else await page.getByRole('tab', { name: label, exact: false }).click();
};

test('a short course draft recovers from an empty name and confirms creation once @mobile', async ({ app, page }) => {
	await activate(page, app);
	await page.clock.install();
	await page.goto(app.origin + '/enseignant/modules/nouveau');
	await readyNavigation(page);

	let posts = 0;
	page.on('request', (request) => {
		if (request.method() === 'POST') posts++;
	});
	await expect(saveStatus(page)).toBeEmpty();
	const submit = page.getByRole('button', { name: 'Créer le cours', exact: true });
	const title = page.getByLabel('Nom du cours', { exact: true });
	const optional = page.locator('summary').filter({ hasText: 'Informations facultatives' });
	await expect(page.getByLabel('Description (optionnel)', { exact: true })).not.toBeVisible();
	await expect(submit).toBeInViewport({ ratio: 1 });
	const nameError = page.locator('#module-form [data-fs-field-error]');
	await expect(async () => {
		await submit.click();
		await expect(nameError).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 60000 });
	await expect(title).toHaveAttribute('aria-invalid', 'true');
	await expect(saveStatus(page)).toBeEmpty();
	await expect(page.locator('#module-feedback-title')).toHaveCount(0);
	const fieldError = page.locator('#module-form [data-fs-field-error]');
	await expect(fieldError).toHaveText('Renseignez un intitulé de 1 à 200 caractères.');
	await expect(page.locator('[data-sonner-toast][data-type="error"]')).toHaveCount(0);
	await expect(title).toHaveAccessibleDescription(/Renseignez un intitulé/);
	await expect(title).toBeFocused();
	await title.fill('A');
	await expect(title).not.toHaveAttribute('aria-invalid', 'true');
	await expect(page.locator('#module-feedback-title')).toHaveCount(0);
	await expect(fieldError).toHaveCount(0);
	await expect(saveStatus(page)).toHaveText(notCreated);
	await page.clock.fastForward(7300);
	await expect(title).toBeFocused();
	await expect(saveStatus(page)).toHaveText(notCreated);
	expect(posts).toBe(0);

	await expect(title).toHaveAccessibleDescription('200 caractères maximum');
	for (const length of [199, 200, 201]) {
		const raw = '  E\u0301    ' + 'a'.repeat(length - 3) + '😀';
		await title.fill(raw);
		await expect(title).toHaveValue(raw);
		await expect(title).toHaveAccessibleDescription(new RegExp(`${length}/200`));
		await expect(submit).toBeEnabled({ enabled: length <= 200 });
	}
	await expect(title).toHaveAttribute('aria-invalid', 'true');
	await expect(title).toHaveAccessibleDescription(/Retirez 1 caractère\./);
	await expect(saveStatus(page)).toBeEmpty();
	await title.press('Enter');
	await expect(submit).toBeDisabled();
	expect(posts).toBe(0);
	const name = 'Test UX — Nouveau cours privé';
	const description = 'Test UX — Description facultative conservée';
	await title.fill(name);
	await expect(saveStatus(page)).toHaveText(notCreated);
	await expect(submit).toBeEnabled();
	await optional.focus();
	await page.keyboard.press('Enter');
	await page.getByLabel('Description (optionnel)', { exact: true }).fill(description);
	expect(posts).toBe(0);
	await confirmCreation(page, submit);

	await expect(page).toHaveURL(/\/enseignant\/modules\/[a-f\d-]{36}$/);
	expect(posts).toBe(1);
	await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
	const notice = page.getByText('Cours créé.', { exact: true });
	await expect(notice).toBeVisible();
	await expect(notice).toHaveCount(1);
	const toolbar = page.locator('.teacher-header:visible').first();
	const bar = await toolbar.boundingBox();
	const toast = page.locator('[data-sonner-toast]').filter({ has: notice });
	await expect.poll(async () => (await toast.boundingBox())?.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
	await expect(page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first()).toBeDisabled();
	await page.reload();
	await expect(title).toHaveValue(name);
	await expect(page.getByLabel('Description (optionnel)', { exact: true })).toHaveValue(description);

	await readyNavigation(page);
	const release = Promise.withResolvers<void>();
	await page.route(
		(url) => url.search === '?/saveModule',
		async (route) => {
			await release.promise;
			await route.continue();
		},
		{ times: 1 }
	);
	const posted = page.waitForRequest(
		(request) => request.url().endsWith('?/saveModule') && request.method() === 'POST'
	);
	const overlong = 'X'.repeat(260);
	await title.fill('  E\u0301    ' + 'a'.repeat(197) + '😀');
	await page.clock.fastForward(1500);
	const request = await posted;
	try {
		expect(await readFormActionCommand(request)).toMatchObject({ title: 'É ' + 'a'.repeat(197) + '😀' });
		await title.fill(overlong);
		await expect(title).toHaveValue(overlong);
	} finally {
		release.resolve();
	}
	expect((await request.response())?.status()).toBe(200);
	await expect(page.locator('#module-form')).toHaveAttribute('aria-busy', 'false');
	await page.clock.fastForward(2500);
	await expect(title).toHaveValue(overlong);
	await expect(title).toHaveAttribute('aria-invalid', 'true');
	await expect(title).toHaveAccessibleDescription(/260\/200/);
	await expect(page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first()).toBeDisabled();
	expect(posts).toBe(2);
	await title.fill(name);
	await page.clock.fastForward(1500);
	await expect(saveStatus(page)).toHaveText('Toutes les modifications sont enregistrées.');
	expect(posts).toBe(3);
	await page.reload();
	await expect(title).toHaveValue(name);
});

test('optional values and originating class survive the short form, full editor and reediting @mobile', async ({
	app,
	page
}) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/nouveau?classe=${app.ids.currentClass}&annee=2026-2027`);
	await readyNavigation(page);
	await expect(async () => {
		await page.getByRole('button', { name: 'Créer le cours', exact: true }).click();
		await expect(page.locator('#module-title')).toBeFocused({ timeout: 1000 });
		await expect(page.locator('#module-title')).toHaveAttribute('aria-invalid', 'true');
	}).toPass({ timeout: 60000 });
	const name =
		'Test UX — Préparation et références privées pour un module au nom très long qui doit revenir à la ligne sur mobile';
	await page.getByLabel('Nom du cours', { exact: true }).fill(name);
	const optional = page.locator('summary').filter({ hasText: 'Informations facultatives' });
	await optional.focus();
	await page.keyboard.press('Enter');
	await expect(optional).toBeFocused();
	const ring = await optional.evaluate((element) => {
		const style = getComputedStyle(element);
		return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
	});
	expect(ring.style).not.toBe('none');
	expect(ring.width).toBeGreaterThanOrEqual(2);
	await page.getByLabel('Description (optionnel)', { exact: true }).fill('Test UX — Description conservée');
	await page
		.getByLabel('Objectifs pédagogiques (optionnel)', { exact: true })
		.fill('Premier objectif\nDeuxième objectif');
	const active = page.locator('#module-objectives');
	const original = page.viewportSize()!;
	for (const viewport of [
		{ width: 390, height: 422 },
		{ width: 844, height: 238 },
		{ width: 844, height: 390 },
		original
	]) {
		await page.setViewportSize(viewport);
		await expect(active).toBeFocused();
		await expect(active).toBeInViewport({ ratio: 1 });
	}
	await optional.focus();
	await page.keyboard.press('Enter');
	const full = page.getByRole('button', { name: 'Ouvrir l’éditeur complet', exact: true });
	await full.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByLabel('Nom du cours', { exact: true })).toBeFocused();
	await expect(page.getByLabel('Description (optionnel)', { exact: true })).toHaveValue(
		'Test UX — Description conservée'
	);
	const submit = page.locator('.editor-save-bar').getByRole('button', { name: 'Créer le cours', exact: true });
	const title = page.getByLabel('Nom du cours', { exact: true });
	const objectives = page.getByLabel('Objectifs pédagogiques (optionnel)', { exact: true });
	await expect(saveStatus(page)).toHaveText(notCreated);
	await expect(title).toHaveValue(name);
	await expect(objectives).toHaveValue('Premier objectif\nDeuxième objectif');
	await page.getByRole('button', { name: 'Revenir au formulaire court' }).click();
	await expect(title).toBeFocused();
	await expect(title).toHaveValue(name);
	await full.click();
	await expect(objectives).toHaveValue('Premier objectif\nDeuxième objectif');
	let posts = 0;
	page.on('request', (request) => {
		if (request.method() === 'POST') posts++;
	});
	const overlong = 'X'.repeat(201);
	await title.fill(overlong);
	await expect(title).toHaveAccessibleDescription(/Retirez 1 caractère\./);
	await expect(saveStatus(page)).toHaveText('Raccourcissez le nom du cours dans Informations pour enregistrer.');
	await expect(submit).toBeDisabled();
	await title.press('Enter');
	await expect(title).toHaveValue(overlong);
	await title.fill('X'.repeat(200));
	await expect(saveStatus(page)).toHaveText(notCreated);
	await expect(submit).toBeEnabled();
	expect(posts).toBe(0);
	await title.fill(' ');
	await objectives.fill('A'.repeat(201));
	await submit.click();
	await expect(title).toHaveAttribute('aria-invalid', 'true');
	await expect(objectives).toHaveAttribute('aria-invalid', 'true');
	await title.fill(name);
	await expect(page.getByRole('button', { name: /^Nom du cours ·/ })).toHaveCount(0);
	await expect(page.getByRole('button', { name: /^Objectifs pédagogiques ·/ })).toBeVisible();
	await expect(objectives).toHaveAttribute('aria-invalid', 'true');
	await objectives.fill('Premier objectif\nDeuxième objectif');
	await expect(page.locator('#module-feedback-title')).toHaveCount(0);
	await expect(saveStatus(page)).toHaveText(notCreated);
	await openSection(page, 'preparation', 'Références privées');
	const source = page.getByLabel('Dossier source local (optionnel)', { exact: true });
	const references = page.locator('summary').filter({ hasText: 'Dossier et références privées' });
	await references.click();
	await expect(source).toBeVisible();
	await source.fill('/fictional/test-ux/private-references');
	await source.focus();
	await expect(source).toBeFocused();
	await confirmCreation(page, submit);
	await expect(page).toHaveURL(new RegExp(`/enseignant/modules/[a-f\\d-]{36}\\?.*classe=${app.ids.currentClass}`));
	expect(new URL(page.url()).searchParams.get('annee')).toBe('2026-2027');
	await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
	await page.goto(app.origin + new URL(page.url()).pathname);
	await readyNavigation(page);
	await expect(page.getByLabel('Description (optionnel)', { exact: true })).toHaveValue(
		'Test UX — Description conservée'
	);
	await expect(page.getByLabel('Objectifs pédagogiques (optionnel)', { exact: true })).toHaveValue(
		'Premier objectif\nDeuxième objectif'
	);
	await openSection(page, 'planning', 'Classe et planning');
	const associatedClass = page.getByRole('group', { name: 'Classe associée', exact: true });
	await expect(associatedClass.getByText(/^B2 Demo(?: · 2026-2027)?$/)).toBeVisible();
	await expect(associatedClass.getByText('À enregistrer', { exact: true })).toHaveCount(0);
	await openSection(page, 'preparation', 'Références privées');
	if (!(await source.isVisible())) await references.click();
	await expect(source).toBeVisible();
	await expect(source).toHaveValue('/fictional/test-ux/private-references');
	const saved = page.waitForResponse(
		(response) => response.url().endsWith('?/saveModule') && response.request().method() === 'POST'
	);
	await source.fill('/fictional/test-ux/revised-references');
	await source.focus();
	const clearance = await page.evaluate(() => {
		const field = document.activeElement!.getBoundingClientRect();
		const bar = document.querySelector('.editor-save-bar')!.getBoundingClientRect();
		return field.bottom <= bar.top || bar.bottom <= field.top;
	});
	expect(clearance).toBe(true);
	await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
	expect((await saved).status()).toBe(200);
	await expect(page.locator('.editor-save-bar [role="status"]')).toHaveText(
		'Toutes les modifications sont enregistrées.'
	);
	await page.reload();
	await readyNavigation(page);
	await openSection(page, 'preparation', 'Références privées');
	if (!(await source.isVisible())) await references.click();
	await expect(source).toHaveValue('/fictional/test-ux/revised-references');
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
