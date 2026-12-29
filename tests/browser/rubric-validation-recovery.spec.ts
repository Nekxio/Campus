import { editRubricSection } from './support/grading.js';
import { createClient } from '@libsql/client';
import { pathToFileURL } from 'node:url';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { createModule } from '../../src/lib/server/teaching/service.js';
import { getRubric, replaceRubric } from '../../src/lib/server/teaching/grading.js';
import { emptyModule } from '../../src/lib/teaching/types.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('three invalid maxima block saving, preserve the draft and recover against the saved baseline @mobile', async ({
	app,
	page
}, info) => {
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	const db = createDatabase(client);
	const assessmentId = crypto.randomUUID();
	const groupId = crypto.randomUUID();
	const labels = [
		'Organisation du document et sémantique HTML',
		'Mise en forme CSS et lisibilité mobile',
		'Présentation et justification des choix'
	];
	try {
		const module = await createModule(db, {
			...emptyModule(),
			title: 'Initiation au web · Test UX'
		});
		const initial = await getRubric(db, module.id);
		await replaceRubric(db, module.id, {
			expectedRevision: initial.module.revision,
			assessments: [
				{
					id: assessmentId,
					title: 'Dossier',
					kind: 'other',
					purpose: 'graded',
					groups: [{ id: groupId, title: 'Production' }],
					lines: [8, 8, 4].map((maxPoints, index) => ({
						id: crypto.randomUUID(),
						groupId,
						label: labels[index],
						description: '',
						maxPoints
					}))
				}
			],
			results: [
				{
					id: crypto.randomUUID(),
					title: 'Note finale',
					rule: { kind: 'points_ratio', assessmentIds: [assessmentId] }
				}
			],
			contexts: []
		});
		const rubric = await getRubric(db, module.id);
		await page.setViewportSize(
			info.project.name === 'desktop' ? { width: 1728, height: 851 } : { width: 375, height: 667 }
		);
		await activate(page, app);
		for (const maxPoints of [0, -1, 1.5]) {
			const response = await page.request.patch(`${app.origin}/api/teaching/modules/${module.id}/rubric`, {
				headers: { origin: app.origin },
				data: {
					expectedRevision: rubric.module.revision,
					assessments: rubric.assessments.map((assessment) => ({
						...assessment,
						lines: assessment.lines.map((line) => ({ ...line, maxPoints }))
					})),
					results: rubric.results,
					contexts: []
				}
			});
			expect(response.status()).toBe(422);
			expect((await response.json()).fields['assessments.0.lines.0.maxPoints']).toBeTruthy();
			expect(await getRubric(db, module.id)).toEqual(rubric);
		}
		await page.goto(`${app.origin}/enseignant/modules/${module.id}/bareme`);
		await editRubricSection(page, 'Dossier');
		const save = page.getByRole('button', { name: 'Enregistrer le barème', exact: true }).first();
		const title = page.getByLabel('Nom de la section', { exact: true });
		await expect(async () => {
			await title.fill('Dossier temporaire');
			await expect(save).toBeEnabled({ timeout: 1000 });
		}).toPass({ timeout: 60000 });
		await title.fill('Dossier');
		await expect(save).toHaveCount(0);
		await page.getByLabel('Libellé du critère 2', { exact: true }).scrollIntoViewIfNeeded();
		await page.screenshot({
			path: info.outputPath('rubric-labels-before-validation.png'),
			fullPage: true
		});
		for (const index of [1, 2, 3]) {
			await page.getByLabel(`Maximum du critère ${index} (pts)`, { exact: true }).fill('0');
		}
		if (info.project.use.hasTouch) {
			// A validation message on blur must not move the jump button out from under the finger.
			await page.getByRole('button', { name: 'Aller à l’enregistrement du barème', exact: true }).tap();
			await expect(page.locator('#rubric-actions')).toBeFocused();
			await expect(save).toBeInViewport({ ratio: 1 });
		}
		const firstMaximum = page.getByLabel('Maximum du critère 1 (pts)', { exact: true });
		const total = page.getByRole('status', {
			name: 'Total des maxima des lignes de Dossier',
			exact: true
		});
		await firstMaximum.press('Tab');
		await expect(firstMaximum).toHaveAttribute('aria-invalid', 'true');
		await expect(save).toBeEnabled();
		await expect(page.locator('.editor-save-bar [role="status"]')).toHaveText(
			'Corrigez les champs signalés avant d’enregistrer. Vos saisies sont conservées.'
		);
		await expect(total).toHaveText('Maximum à corriger');
		await expect(page.getByText(/NaN|Infinity/)).toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'Dossier', exact: true })).toBeVisible();
		await expect(page.getByLabel('Groupe du critère 1', { exact: true })).toHaveCount(0);
		for (const [index, label] of labels.entries()) {
			await expect(page.getByLabel(`Libellé du critère ${index + 1}`, { exact: true })).toHaveValue(label);
			await expect(page.getByLabel(`Maximum du critère ${index + 1} (pts)`, { exact: true })).toHaveValue('0');
		}
		expect(await getRubric(db, module.id)).toEqual(rubric);
		const error = page.getByRole('button', { name: /Dossier · Maximum · Le maximum doit/ }).first();
		await error.focus();
		await page.keyboard.press('Enter');
		await expect(firstMaximum).toBeFocused();
		await expect(firstMaximum).toHaveAccessibleDescription(/Le maximum doit être un entier positif\./);
		await page.screenshot({ path: info.outputPath('rubric-invalid-maxima.png'), fullPage: true });
		await page.getByRole('button', { name: 'Retour à la grille', exact: true }).click();
		const leaveDialog = page.getByRole('alertdialog');
		await expect(leaveDialog).toBeVisible();
		await leaveDialog.getByRole('button', { name: 'Continuer à modifier', exact: true }).click();
		await expect(firstMaximum).toHaveValue('0');
		for (const [index, value] of [8, 8, 4].entries()) {
			await page.getByLabel(`Maximum du critère ${index + 1} (pts)`, { exact: true }).fill(String(value));
		}
		await expect(firstMaximum).not.toHaveAttribute('aria-invalid', 'true');
		await expect(save).toHaveCount(0);
		await expect(total).toHaveText('20 pts');
		await firstMaximum.fill('9');
		await expect(save).toBeEnabled();
		const savedResponse = page.waitForResponse(
			(response) =>
				response.request().method() === 'POST' && response.url().includes(`/modules/${module.id}/bareme?/saveRubric`)
		);
		await save.click();
		expect((await savedResponse).status()).toBe(200);
		await expect(save).toHaveCount(0);
		await page.reload();
		await editRubricSection(page, 'Dossier');
		await expect(firstMaximum).toHaveValue('9');
		const longLabel = page.getByLabel('Libellé du critère 2', { exact: true });
		await longLabel.focus();
		await expect(longLabel).toBeFocused();
		expect(await longLabel.evaluate((field) => field.scrollHeight - field.clientHeight)).toBeLessThanOrEqual(1);
		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
			await expect
				.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
				.toBe(colorScheme === 'dark');
			await page.screenshot({
				path: info.outputPath(`rubric-labels-${colorScheme}.png`),
				fullPage: true
			});
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
		}
	} finally {
		client.close();
	}
});
