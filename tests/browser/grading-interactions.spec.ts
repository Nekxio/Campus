import { editRubricSection } from './support/grading.js';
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
	const sections = page.getByRole('region', { name: 'Évaluations et critères' }).getByRole('heading', { level: 2 });
	await expect(sections).toHaveCount(3);
	await editRubricSection(page, 'Projet');
	const originalSections = await sections.allTextContents();
	const writes: string[] = [];
	page.on('request', (request) => {
		if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) writes.push(request.url());
	});
	for (let index = 0; index < 3; index++) {
		await page.getByRole('button', { name: 'Ajouter une section', exact: true }).click();
		await expect(sections).toHaveCount(4 + index);
		await expect(page.getByRole('button', { name: 'Annuler le brouillon', exact: true })).toBeVisible();
	}
	await expect(sections.last()).toHaveText('Nouvelle section');
	await page.screenshot({
		path: info.outputPath('three-drafts-cancel-action.png'),
		fullPage: true
	});
	for (let index = 0; index < 3; index++) {
		const cancel = page.getByRole('button', { name: 'Annuler le brouillon', exact: true });
		await cancel.focus();
		await page.keyboard.press('Enter');
		await expect(sections).toHaveCount(5 - index);
	}
	expect(await sections.allTextContents()).toEqual(originalSections);
	await editRubricSection(page, 'Quiz');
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
	await expect(sections).toHaveCount(3);
	await expect(assessmentName).toHaveValue(originalName);
	await page.getByRole('button', { name: 'Retirer la section', exact: true }).click();
	await dialog.getByRole('button', { name: 'Retirer du brouillon', exact: true }).click();
	await expect(sections).toHaveCount(2);
	expect(writes).toEqual([]);
	// Discard this isolated fixture's local draft: no save has been issued.
	page.once('dialog', (confirmation) => confirmation.accept());
	await page.reload();
	await expect(sections).toHaveCount(3);
	expect(await sections.allTextContents()).toEqual(originalSections);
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
