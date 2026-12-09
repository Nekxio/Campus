import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('annual close requires explicit module choices and retains the continued public URL', async ({
	app,
	page,
	request
}) => {
	test.setTimeout(360000);
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/classes/annees?annee=2026-2027`);
	await page.getByRole('button', { name: 'Préparer la clôture', exact: true }).click();
	const summary = page.getByRole('region', { name: 'Bilan de l’année', exact: true });
	await expect(summary).toContainText('Suppression définitive dans Campus');
	await expect(summary).toContainText('Un PDF ne permet pas de restaurer les corrections détaillées.');
	await page.getByRole('button', { name: 'Vérifier et confirmer la clôture', exact: true }).click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog).toBeVisible({ timeout: 15000 });
	await expect(dialog.getByText('Réglages à vérifier : 0 à reprendre, 3 à mettre de côté.')).toBeVisible();
	await expect(dialog.locator('select')).toHaveCount(3);
	for (const choice of await dialog.locator('select').all()) await expect(choice).toHaveValue('pause');
	await expect(dialog.getByLabel('Année de reprise (optionnel)', { exact: true })).toHaveValue('');
	await dialog.getByLabel('Année de reprise (optionnel)', { exact: true }).fill('2027-2028');
	await dialog.getByLabel('Application web · publication démo', { exact: true }).selectOption('continue');
	await expect(dialog.getByText('Réglages à vérifier : 1 à reprendre, 2 à mettre de côté.')).toBeVisible();
	await expect(dialog.getByLabel('Année de reprise', { exact: true })).toHaveAttribute('required', '');
	await expect(dialog.getByLabel('Année de reprise', { exact: true })).toHaveValue('2027-2028');
	await dialog.getByLabel('Recopiez l’année 2026-2027', { exact: true }).fill('2026-2027');
	await dialog.getByRole('checkbox').check();
	const closed = page.waitForResponse(
		(response) =>
			response.url().endsWith('/enseignant/classes/annees?/decideYear') && response.request().method() === 'POST',
		{ timeout: 30000 }
	);
	await dialog.getByRole('button', { name: 'Clôturer 2026-2027', exact: true }).click();
	expect((await closed).status()).toBe(200);
	await expect(dialog).not.toBeVisible();
	const retained = await request.get(`${app.origin}/modules/${app.ids.publicationContext}`);
	expect(retained.ok()).toBe(true);
	await page.goto(`${app.origin}/enseignant/classes/annees?annee=2027-2028`);
	await expect(page.getByText(/0 étudiant/).first()).toBeVisible();
	expect(errors).toEqual([]);
});
