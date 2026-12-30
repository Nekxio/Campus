import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { pathToFileURL } from 'node:url';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { teachingContexts } from '../../src/lib/server/db/schema.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionCommand } from './support/form-actions.js';

test('an explicitly opened historical publication keeps its year and can still be unpublished', async ({
	app,
	page
}, info) => {
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 844 });
	await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		await createDatabase(client)
			.update(teachingContexts)
			.set({ archivedAt: new Date() })
			.where(eq(teachingContexts.id, app.ids.publicationContext));
	} finally {
		client.close();
	}
	await activate(page, app);
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?contexte=${app.ids.publicationContext}`
	);
	const scope = page.locator('.publication-scope');
	await expect(scope.getByRole('combobox')).toHaveCount(0);
	await expect(scope.getByLabel('Classe sélectionnée', { exact: true })).toContainText('2026-2027');
	await expect(scope.getByRole('link', { name: 'Fin d’année', exact: true })).toHaveAttribute(
		'href',
		'/enseignant/classes/annees?annee=2026-2027'
	);
	await expect(page.getByRole('button', { name: /^Publier / })).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
	await page.screenshot({ path: info.outputPath('historical-publication-context.png'), fullPage: true });
	await page.getByRole('button', { name: 'Dépublier', exact: true }).click();
	const confirmation = page.getByRole('alertdialog', { name: 'Dépublier ce cours ?', exact: true });
	await expect(confirmation).toContainText('2026-2027');
	const decided = page.waitForResponse(
		(response) =>
			response.url().endsWith(`/enseignant/modules/${app.ids.publicationModule}/publication?/decidePublication`) &&
			response.request().method() === 'POST',
		{ timeout: 30000 }
	);
	await confirmation.getByRole('button', { name: 'Dépublier ce cours', exact: true }).click();
	const saved = await decided;
	expect(saved.status()).toBe(200);
	expect(await readFormActionCommand(saved.request())).toMatchObject({
		contextId: app.ids.publicationContext,
		action: 'unpublish',
		confirm: true
	});
	await expect(page.locator('.publication-state')).toContainText('La page du cours n’est plus consultable.');
	await expect(page.locator('.publication-state')).toBeFocused();
	await expect(page.getByRole('button', { name: 'Dépublier', exact: true })).toHaveCount(0);
});
