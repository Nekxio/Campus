import { createClient } from '@libsql/client';
import { pathToFileURL } from 'node:url';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('recent activity is private and attributes a committed teacher action without its content', async ({
	app,
	page
}) => {
	const url = app.origin + '/enseignant/applications';
	await page.goto(url);
	await expect(page.getByRole('region', { name: 'Activité récente' })).toHaveCount(0);
	const fixture = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		await fixture.execute('DELETE FROM teacher_activity');
	} finally {
		fixture.close();
	}
	await activate(page, app);
	await page.goto(url);
	const activity = page.getByRole('region', { name: 'Activité récente' });
	await expect(activity.getByText('Aucune action récente.')).toBeVisible();

	await page.goto(app.origin + '/enseignant/compte');
	await expect(page.locator('#profile-form')).toHaveAttribute('data-enhanced', 'true');
	await page.getByRole('textbox', { name: 'Nom et prénom' }).fill('Nom témoin confidentiel');
	await page.getByRole('button', { name: 'Enregistrer' }).click();
	await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText('Votre nom a été enregistré.');
	await page.goto(url);
	const row = activity.getByRole('listitem');
	await expect(row).toHaveCount(1);
	await expect(row).toContainText('Modification du profil');
	await expect(row).toContainText('Vous');
	await expect(row).toContainText('Terminée');
	await expect(row.locator('time')).toHaveAttribute('datetime', /^20\d\d-/);
	const receipt = row.locator('code');
	await expect(receipt).toBeHidden();
	await row.locator('summary').press('Enter');
	await expect(receipt).toBeVisible();
	await expect(receipt).toHaveText(/^[0-9a-f-]{36}$/);
	await expect(activity).not.toContainText('Nom témoin confidentiel');
	await expect(activity).not.toContainText('teacher-browser@example.test');
	await page.setViewportSize({ width: 320, height: 680 });
	await page.locator('html').evaluate((element) => (element.style.fontSize = '200%'));
	await expect(row.getByText('Terminée', { exact: true })).toBeVisible();
	const overflows = await page
		.locator('main :is(summary, span, label, p):not(.sr-only)')
		.evaluateAll((elements) =>
			elements
				.filter((element) => element.clientWidth && element.scrollWidth > element.clientWidth + 1)
				.map((element) => element.textContent?.trim())
		);
	expect(overflows).toEqual([]);
});
