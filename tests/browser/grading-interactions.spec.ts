import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('three new assessments can be cancelled while saved assessments require an explicit withdrawal', async ({
	page,
	app
}, info) => {
	const uiErrors: string[] = [];
	page.on('pageerror', (error) => uiErrors.push(error.message));
	page.on('console', async (message) => {
		if (message.type() === 'error') uiErrors.push(message.text());
		if (message.type() === 'error')
			console.info(
				'Fictional rubric console:',
				await Promise.all(
					message
						.args()
						.map((argument) => argument.evaluate((value) => (value instanceof Error ? value.stack : String(value))))
				)
			);
	});
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/modules/' + app.ids.module + '/bareme');
	const tabs = page.getByRole('tablist', { name: 'Sections du module' }).getByRole('tab');
	await expect(tabs).toHaveCount(3);
	await expect(async () => {
		await tabs.nth(1).click();
		await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true', { timeout: 1000 });
	}).toPass({ timeout: 60000 });
	const originalTabs = await tabs.allTextContents();
	const writes: string[] = [];
	page.on('request', (request) => {
		if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) writes.push(request.url());
	});
	for (let index = 0; index < 3; index++) {
		await page.getByRole('button', { name: 'Ajouter une section', exact: true }).click();
		await expect(tabs).toHaveCount(4 + index);
		await expect(page.getByRole('button', { name: 'Annuler le brouillon', exact: true })).toBeVisible();
	}
	await expect(tabs.last()).toHaveAccessibleName(/\b1 pts$/);
	await page.screenshot({
		path: info.outputPath('three-drafts-cancel-action.png'),
		fullPage: true
	});
	for (let index = 0; index < 3; index++) {
		await tabs.last().click();
		const cancel = page.getByRole('button', { name: 'Annuler le brouillon', exact: true });
		await cancel.focus();
		await page.keyboard.press('Enter');
		await expect(tabs).toHaveCount(5 - index);
	}
	expect(await tabs.allTextContents()).toEqual(originalTabs);
	await tabs.first().click();
	const assessmentName = page.getByLabel('Nom de la section', { exact: true }).filter({ visible: true });
	const originalName = await assessmentName.inputValue();
	await expect(page.getByRole('button', { name: 'Retirer la section', exact: true })).toHaveText('');
	await page.getByRole('button', { name: 'Retirer la section', exact: true }).click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog).toContainText('Les points déjà enregistrés seront conservés');
	await expect(dialog).toContainText('Enregistrer le barème');
	await page.screenshot({
		path: info.outputPath('saved-assessment-withdrawal-confirmation.png'),
		fullPage: true
	});
	await dialog.getByRole('button', { name: 'Conserver la section', exact: true }).click();
	await expect(tabs).toHaveCount(3);
	await expect(assessmentName).toHaveValue(originalName);
	await page.getByRole('button', { name: 'Retirer la section', exact: true }).click();
	await dialog.getByRole('button', { name: 'Retirer du brouillon', exact: true }).click();
	await expect(tabs).toHaveCount(2);
	expect(writes).toEqual([]);
	// Discard this isolated fixture's local draft: no save has been issued.
	page.once('dialog', (confirmation) => confirmation.accept());
	await page.reload();
	await expect(tabs).toHaveCount(3);
	expect(await tabs.allTextContents()).toEqual(originalTabs);
	expect(uiErrors).toEqual([]);
	await info.attach('assessment-withdrawal', {
		body: JSON.stringify({
			draftsAddedAndCancelled: 3,
			savedAssessmentsPreserved: 3,
			defaultMaximum: 1,
			writes
		}),
		contentType: 'application/json'
	});
});
