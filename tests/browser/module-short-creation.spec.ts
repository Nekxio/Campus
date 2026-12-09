import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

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
	const select = page.getByLabel('Section du module', { exact: true });
	if (await select.isVisible()) await select.selectOption(value);
	else await page.getByRole('tab', { name: label, exact: false }).click();
};

test('a short course draft recovers from an empty name and confirms creation once @mobile', async ({ app, page }) => {
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/modules/nouveau');
	await readyNavigation(page);

	const submit = page.getByRole('button', { name: 'Créer le cours', exact: true });
	const title = page.getByLabel('Nom du module', { exact: true });
	const optional = page.locator('summary').filter({ hasText: 'Informations facultatives' });
	await expect(page.getByLabel('Description (optionnel)', { exact: true })).not.toBeVisible();
	await expect(submit).toBeInViewport({ ratio: 1 });
	const nameError = page.getByRole('button', { name: /^Nom du module ·/ });
	await expect(async () => {
		await submit.click();
		await expect(nameError).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 60000 });
	await expect(title).toHaveAttribute('aria-invalid', 'true');
	await nameError.focus();
	await page.keyboard.press('Enter');
	await expect(title).toBeFocused();

	const name = 'Test UX — Nouveau cours privé';
	const description = 'Test UX — Description facultative conservée';
	await title.fill(name);
	await optional.focus();
	await page.keyboard.press('Enter');
	await page.getByLabel('Description (optionnel)', { exact: true }).fill(description);
	await submit.focus();
	await page.keyboard.press('Enter');

	await expect(page).toHaveURL(/\/enseignant\/modules\/[a-f\d-]{36}$/);
	await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
	const notice = page.getByText('Cours créé.', { exact: true });
	await expect(notice).toBeVisible();
	await expect(notice).toHaveCount(1);
	await expect(page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first()).toBeDisabled();
	await page.reload();
	await expect(title).toHaveValue(name);
	await expect(page.getByLabel('Description (optionnel)', { exact: true })).toHaveValue(description);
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
		await expect(page.getByRole('button', { name: /^Nom du module ·/ })).toBeVisible({
			timeout: 1000
		});
	}).toPass({ timeout: 60000 });
	const name =
		'Test UX — Préparation et références privées pour un module au nom très long qui doit revenir à la ligne sur mobile';
	await page.getByLabel('Nom du module', { exact: true }).fill(name);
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
	await optional.focus();
	await page.keyboard.press('Enter');
	const full = page.getByRole('button', { name: 'Ouvrir l’éditeur complet', exact: true });
	await full.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByLabel('Nom du module', { exact: true })).toBeFocused();
	await expect(page.getByLabel('Description (optionnel)', { exact: true })).toHaveValue(
		'Test UX — Description conservée'
	);
	await openSection(page, 'preparation', 'Références privées');
	const source = page.getByLabel('Dossier source local (optionnel)', { exact: true });
	const references = page.locator('summary').filter({ hasText: 'Dossier et références privées' });
	await references.click();
	await expect(source).toBeVisible();
	await source.fill('/fictional/test-ux/private-references');
	await source.focus();
	await expect(source).toBeFocused();
	const submit = page.locator('.editor-save-bar').getByRole('button', { name: 'Créer le cours', exact: true });
	await submit.focus();
	await expect(submit).toBeFocused();
	await page.keyboard.press('Enter');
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
	await source.fill('/fictional/test-ux/revised-references');
	await source.focus();
	const clearance = await page.evaluate(() => {
		const field = document.activeElement!.getBoundingClientRect();
		const bar = document.querySelector('.editor-save-bar')!.getBoundingClientRect();
		return field.bottom <= bar.top || bar.bottom <= field.top;
	});
	expect(clearance).toBe(true);
	await page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first().click();
	await expect(page.getByText('Module enregistré.', { exact: true }).first()).toBeVisible();
	await page.reload();
	await readyNavigation(page);
	await openSection(page, 'preparation', 'Références privées');
	if (!(await source.isVisible())) await references.click();
	await expect(source).toHaveValue('/fictional/test-ux/revised-references');
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
