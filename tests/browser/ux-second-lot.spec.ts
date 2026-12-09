import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('rubric save warns only when existing corrections are affected', async ({ app, page }) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}/bareme`);
	const tab = page.getByRole('tab', { name: /^Projet/ });
	await expect(async () => {
		await tab.click();
		await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1000 });
	}).toPass({ timeout: 60000 });
	const panel = page.getByRole('tabpanel');
	const title = panel.getByLabel('Nom de la section', { exact: true });
	await title.fill('Test UX — Intitulé corrigé');
	await page.getByRole('button', { name: 'Enregistrer le barème', exact: true }).first().click();
	await expect(page.getByText('Barème enregistré.', { exact: true }).first()).toBeVisible();
	const maximum = panel.getByLabel('Maximum du critère 1 (pts)', { exact: true });
	await maximum.fill('21');
	const submit = page.getByRole('button', { name: 'Enregistrer le barème', exact: true }).first();
	await submit.focus();
	await expect(submit).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.getByText(/Barème enregistré\. Les points sont conservés/).first()).toBeVisible();
});
