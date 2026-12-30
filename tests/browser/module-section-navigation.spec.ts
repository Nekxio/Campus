import type { Page } from '@playwright/test';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionReceipt } from './support/form-actions.js';

const modulePanel = (page: Page, name: string) =>
	page.getByRole('tabpanel').filter({ has: page.getByRole('heading', { name, exact: true }) });

const chooseSection = async (page: Page, value: string, name: string) => {
	const selector = page.getByLabel('Section du cours', { exact: true });
	if (await selector.isVisible()) await selector.selectOption(value);
	else {
		await page.getByRole('tab', { name, exact: false }).focus();
		await page.keyboard.press('Enter');
	}
	await expect(modulePanel(page, name)).toBeVisible();
};

test('workshop dossier shortcut restores the filter and scroll position @mobile', async ({ app, page, isMobile }) => {
	await page.setViewportSize({ width: isMobile ? 320 : 1024, height: 812 });
	await activate(page, app);
	const path = `${app.origin}/enseignant/modules/${app.ids.module}`;
	await page.goto(path + '/atelier?contexte=' + app.ids.currentContext);
	await expect(page.getByRole('searchbox', { name: 'Rechercher un contenu dans l’atelier' })).toBeEnabled();
	const shortcut = page.getByRole('link', { name: 'Dossiers à remettre', exact: true });
	await shortcut.click();
	await expect(page).toHaveURL(/#course-dossiers$/);
	const destination = new URL(page.url());
	expect(destination.searchParams.get('section')).toBe('resources');
	expect(destination.searchParams.get('contenu')).toBe('instructions');
	expect(destination.searchParams.get('contexte')).toBe(app.ids.currentContext);
	const filters = page.getByRole('group', { name: 'Afficher les contenus étudiants' });
	const instructions = filters.getByRole('button', { name: 'Consignes et dossiers', exact: true });
	const dossiers = page.locator('#course-dossiers');
	await expect(instructions).toHaveAttribute('aria-pressed', 'true');
	await expect(dossiers.getByText('Dossiers à remettre', { exact: true })).toBeInViewport();
	await expect(dossiers.getByLabel(/^Consignes du dossier/)).toHaveCount(0);
	const choice = dossiers.getByLabel('Évaluation du dossier', { exact: true });
	for (const assessmentId of [app.ids.project, app.ids.oral]) {
		await choice.selectOption(assessmentId);
		const saved = page.waitForResponse(
			(response) => response.url() === path + '?/saveModule' && response.request().method() === 'POST'
		);
		await dossiers.getByRole('button', { name: 'Ajouter le dossier' }).click();
		expect(await readFormActionReceipt(await saved)).toMatchObject({
			studentContent: { dossiers: expect.arrayContaining([expect.objectContaining({ assessmentId })]) }
		});
		await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
	}
	await expect(dossiers.getByLabel(/^Consignes du dossier/)).toHaveCount(2);
	await expect(choice).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
	const last = page.locator('#dossier-' + app.ids.oral + '-instructions');
	await last.scrollIntoViewIfNeeded();
	const top = await page.evaluate(() => scrollY);
	expect(top).toBeGreaterThan(0);
	// Switch without scrolling back up to the filter bar.
	await filters.getByRole('button', { name: 'Liens', exact: true }).dispatchEvent('click');
	await expect(dossiers).toHaveCount(0);
	await page.evaluate(() => window.scrollTo(0, 0));
	await page.goBack();
	await expect(page).toHaveURL(destination.href);
	await expect(instructions).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(top, 0);
	await expect(last).toBeInViewport();
	await filters.getByRole('button', { name: 'Tout', exact: true }).click();
	await expect(page.locator('#course-links')).toBeVisible();
	await expect(last).toBeVisible();
	const field = page.locator('#module-instructions');
	const aboveSaveBar = () =>
		field.evaluate(
			(node) =>
				node.getBoundingClientRect().bottom <= document.querySelector('.editor-save-bar')!.getBoundingClientRect().top
		);
	await field.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().top - innerHeight + 48));
	await field.focus();
	await expect(field).toBeFocused();
	await expect(field).toBeInViewport({ ratio: 1 });
	await expect.poll(aboveSaveBar).toBe(true);
	if (isMobile) await expect(page.locator('.editor-save-bar')).toHaveCSS('position', 'static');
	else await expect(page.getByRole('button', { name: 'Enregistrer le cours', exact: true })).toBeInViewport();
	await page.reload();
	await expect(dossiers.getByLabel(/^Consignes du dossier/)).toHaveCount(2);
	const direct = path + '?section=resources&contenu=instructions#module-instructions';
	const response = await page.goto(direct);
	expect(response?.status()).toBe(200);
	await expect(page).toHaveURL(direct);
	await expect(field).toHaveCount(1);
	await expect(page.locator('textarea[name="studentContent.instructions"]')).toHaveId('module-instructions');
	await expect(field).toHaveAccessibleName('Consignes générales (optionnel)');
	await expect(field).toBeFocused();
	await expect(field).toBeInViewport();
	await expect(instructions).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(aboveSaveBar).toBe(true);
});

test('library preparation shortcuts open preparation and section URLs survive reload and history with drafts', async ({
	app,
	page
}, info) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules`);
	const shortcut = page.getByRole('link', { name: 'Préparer', exact: true }).filter({ visible: true }).first();
	await expect(shortcut).toHaveAttribute('href', /[?&]section=preparation(?:&|$)/);
	await shortcut.focus();
	await Promise.all([
		page.waitForURL(/[?&]section=preparation(?:&|$)/, { waitUntil: 'domcontentloaded' }),
		page.keyboard.press('Enter')
	]);
	await expect(modulePanel(page, 'Références privées')).toBeVisible();
	const query = new URLSearchParams({
		section: 'planning',
		classe: app.ids.currentClass,
		contexte: app.ids.currentContext,
		annee: '2026-2027'
	});
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}?${query}`);
	await expect(modulePanel(page, 'Classe et planning')).toBeVisible();
	await readyModuleEditor(page);
	await chooseSection(page, 'planning', 'Classe et planning');
	await chooseSection(page, 'preparation', 'Références privées');
	await expect.poll(() => new URL(page.url()).searchParams.get('section')).toBe('preparation');
	for (const [key, value] of query)
		if (key !== 'section') expect(new URL(page.url()).searchParams.get(key)).toBe(value);
	await page.reload();
	await expect(modulePanel(page, 'Références privées')).toBeVisible();
	await readyModuleEditor(page);
	await chooseSection(page, 'preparation', 'Références privées');
	const references = page.locator('summary').filter({ hasText: 'Dossier et références privées' });
	const sourceFolder = page.getByLabel('Dossier source local (optionnel)', { exact: true });
	await references.click();
	await sourceFolder.fill('/fictional/draft');
	await chooseSection(page, 'planning', 'Classe et planning');
	await page.goBack();
	await expect(modulePanel(page, 'Références privées')).toBeVisible();
	if (!(await sourceFolder.isVisible())) await references.click();
	await expect(sourceFolder).toHaveValue('/fictional/draft');
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await page.goForward();
	await expect(modulePanel(page, 'Classe et planning')).toBeVisible();
	await expect.poll(() => new URL(page.url()).searchParams.get('section')).toBe('planning');
	await page.screenshot({ path: info.outputPath('module-planning-history.png'), fullPage: true });
	await chooseSection(page, 'information', 'Informations');
	await expect(page.getByRole('complementary', { name: 'Compléter le module' })).toHaveCount(0);
	await expect(page.getByText('Classes associées', { exact: true })).toHaveCount(0);
	await chooseSection(page, 'resources', 'Contenu étudiant');
	await expect(
		modulePanel(page, 'Contenu étudiant').getByText(
			'Quand la diffusion automatique est activée, les enregistrements mettent à jour la page étudiante. Rendre visible un lien masqué ou un document en brouillon suspend cette diffusion jusqu’à votre validation dans Partage. Les documents en brouillon restent privés.',
			{ exact: true }
		)
	).toBeVisible();
	await page.getByRole('button', { name: 'Ajouter un support', exact: true }).focus();
	await expect(page.getByRole('button', { name: 'Ajouter un support', exact: true })).toBeFocused();
	await page.screenshot({
		path: info.outputPath('student-links-publication-help.png'),
		fullPage: true
	});

	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
