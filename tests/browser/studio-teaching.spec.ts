import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';

test('class directory, roster filtering and module task rail retain the teaching context', async ({
	app,
	page
}, info) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/classes?classe=${app.ids.currentClass}`);
	await expect(page.getByRole('heading', { name: 'Mes classes', exact: true })).toBeVisible();
	const createClass = page.getByRole('button', { name: 'Nouvelle classe', exact: true });
	await expect(page.getByRole('button', { name: 'Rechercher dans Campus' })).toBeEnabled();
	await createClass.press('Enter');
	const name = page.getByRole('textbox', { name: 'Nom de la classe' });
	await name.fill('Classe en préparation');
	await name.press('Escape');
	const discard = page.getByRole('alertdialog');
	await discard.getByRole('button', { name: 'Continuer à modifier' }).press('Enter');
	await expect(name).toHaveValue('Classe en préparation');
	await expect(name).toBeFocused();
	await name.press('Escape');
	await discard.getByRole('button', { name: 'Abandonner la saisie' }).press('Enter');
	await expect(createClass).toBeFocused();
	const roster = page.getByRole('table', { name: /^Étudiants de/ });
	const names = await roster.locator('tbody tr').count();
	await page.getByRole('searchbox', { name: 'Rechercher un étudiant' }).fill('Nom introuvable dans cette classe');
	await expect(page.getByText('Aucun étudiant trouvé', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Effacer la recherche', exact: true }).click();
	await expect(page.getByRole('searchbox', { name: 'Rechercher un étudiant' })).toBeFocused();
	await expect(roster.locator('tbody tr')).toHaveCount(names);
	await page.getByRole('searchbox', { name: 'Rechercher un étudiant' }).fill('Bernard lea');
	await expect(roster.locator('tbody tr')).toHaveCount(1);
	await expect(roster).toContainText('Léa Bernard');
	await page.getByRole('link', { name: 'Notation · Application web · démo', exact: true }).click();
	await expect(page).toHaveURL((url) => url.searchParams.get('contexte') === app.ids.currentContext);
	await expect(page.getByRole('heading', { name: 'Notation', exact: true })).toBeVisible();
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.module}?classe=${app.ids.currentClass}&contexte=${app.ids.currentContext}`
	);
	await readyModuleEditor(page);
	const mobile = page.getByLabel('Section du cours', { exact: true });
	if (await mobile.isVisible()) await mobile.selectOption('preparation');
	else {
		const rail = page.getByRole('tablist', { name: 'Sections du cours' });
		await expect(rail).toHaveAttribute('aria-orientation', 'vertical');
		await page.getByRole('tab', { name: 'Informations', exact: false }).focus();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
	}
	await expect(page.getByRole('tabpanel', { name: 'Références privées', exact: false })).toBeVisible();
	const references = page.locator('summary').filter({ hasText: 'Dossier et références privées' });
	const sourceFolder = page.getByLabel('Dossier source local (optionnel)', { exact: true });
	await references.click();
	await sourceFolder.fill('/fictional/draft');
	if (await mobile.isVisible()) await mobile.selectOption('planning');
	else await page.getByRole('tab', { name: 'Classe et planning', exact: false }).click();
	await page.goBack();
	if (!(await sourceFolder.isVisible())) await references.click();
	await expect(sourceFolder).toHaveValue('/fictional/draft');
	expect(new URL(page.url()).searchParams.get('classe')).toBe(app.ids.currentClass);
	expect(new URL(page.url()).searchParams.get('contexte')).toBe(app.ids.currentContext);
	await page.screenshot({ path: info.outputPath('studio-teaching.png'), fullPage: true });
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
