import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, readyModuleEditor, test } from './fixtures.js';
import { activate } from './support/auth.js';
import { classPdfPanel, classPdfTrigger, closeClassPdf } from './support/grading.js';

const position = (region: Locator) =>
	region.evaluate((element) => {
		const { top, left, width, height } = element.getBoundingClientRect();
		return { top: top + window.scrollY, left, width, height, pageHeight: document.documentElement.scrollHeight };
	});

const openWithoutMoving = async (page: Page, trigger: Locator, revealed: Locator, region: Locator, info: TestInfo) => {
	await expect(trigger).toBeEnabled();
	await trigger.scrollIntoViewIfNeeded();
	await page.evaluate(() => document.fonts.ready);
	const before = await position(region);
	await page.screenshot({ path: info.outputPath('closed.png'), animations: 'disabled' });
	await trigger.click();
	await expect(revealed).toBeVisible({ timeout: 5000 });
	await page.screenshot({ path: info.outputPath('open.png'), animations: 'disabled' });
	expect.soft(await position(region)).toEqual(before);
};

test('class PDF details leave the grading list in place', async ({ app, page }, info) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/notation?module=${app.ids.module}&contexte=${app.ids.currentContext}`);

	const trigger = classPdfTrigger(page);
	const register = page.locator('.grading-register');
	await expect(trigger).toBeEnabled();
	await page.evaluate(() => document.fonts.ready);
	const theme = page.getByRole('button', { name: 'Choisir le thème' });
	await theme.focus();
	const positionBeforeMenu = await position(register);
	await theme.press('Enter');
	await expect(page.getByRole('menuitemradio', { name: 'Thème sombre' })).toBeVisible();
	expect(await position(register)).toEqual(positionBeforeMenu);
	await page.keyboard.press('Escape');
	await expect(theme).toBeFocused();

	const correction = page.getByRole('link', { name: /^Ouvrir la correction de/ });
	await openWithoutMoving(page, trigger, correction, register, info);
	await expect(classPdfPanel(page).getByRole('link', { name: /^Ouvrir la correction de/ })).toBeVisible();
	await closeClassPdf(page);
});

test('rubric simulation preserves the layout and keeps fictional scores when closed', async ({ app, page }, info) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}/bareme`);

	const trigger = page.getByRole('button', { name: 'Simuler un résultat', exact: true });
	const deadlines = page.locator('#echeances');
	const description = page.getByText(/^Essayez des points fictifs/);
	await openWithoutMoving(page, trigger, description, deadlines, info);
	const panel = page.getByRole('dialog', { name: 'Simuler un résultat', exact: true });
	await expect(panel).toBeVisible({ timeout: 4000 });
	const project = panel.locator('summary').filter({ hasText: 'Projet' });
	await project.click();
	const points = panel.getByLabel(/^Navigation/);
	await points.fill('1');
	await page.keyboard.press('Escape');
	await expect(panel).toBeHidden();
	await expect(page.getByRole('button', { name: 'Simuler un résultat', exact: true })).toBeFocused();
	await trigger.click();
	await project.click();
	await expect(points).toHaveValue('1');
});

test('a long publication comparison scrolls independently of the preview', async ({ app, page }, info) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await activate(page, app);
	const course = `${app.origin}/enseignant/modules/${app.ids.publicationModule}`;
	const context = `contexte=${app.ids.publicationContext}`;
	const review = `${course}/publication?${context}`;
	await page.goto(review);
	await page.getByRole('button', { name: 'Approuver les contenus et activer la diffusion' }).click();
	await expect(page.getByRole('heading', { name: 'Diffusion automatique' })).toBeVisible();

	await page.goto(`${course}?section=information&${context}`);
	await readyModuleEditor(page);
	const paragraphs = Array.from(
		{ length: 42 },
		(_, index) => `Séance ${index + 1}. Relire les ressources et préparer un exemple pour la prochaine séance.`
	);
	await page.getByRole('textbox', { name: 'Description (optionnel)', exact: true }).fill(paragraphs.join('\n\n'));
	await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
	await expect
		.poll(async () => await (await page.request.get(`${app.origin}/modules/${app.ids.publicationContext}`)).text())
		.toContain('Séance 42.');
	await page.goto(review);

	const trigger = page.getByRole('button', { name: /^Dernières modifications diffusées \(/ });
	const preview = page.locator('.preview-frame');
	const panel = page.getByRole('dialog', { name: 'Dernières modifications diffusées', exact: true });
	await openWithoutMoving(page, trigger, panel, preview, info);
	await expect(panel.getByText(/Séance 42\./)).toBeAttached();
	const content = panel.getByRole('region', { name: 'Détail des modifications', exact: true });
	await content.focus();
	await page.keyboard.press('End');
	await expect.poll(() => content.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
	await expect(panel.getByRole('button', { name: 'Fermer le panneau' })).toBeInViewport();
	await page.keyboard.press('Escape');
	await expect(panel).toBeHidden();
	await expect(page.getByRole('button', { name: /^Dernières modifications diffusées \(/ })).toBeFocused();
});
