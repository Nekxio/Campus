import { chmod } from 'node:fs/promises';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionReceipt } from './support/form-actions.js';
import { readPdfText } from './support/pdf.js';
import {
	rubricEditor,
	classPdfPanel,
	classPdfTrigger,
	closeClassPdf,
	gradingRows,
	returnToGradingClass,
	setGradingFilters,
	showGradingContext
} from './support/grading.js';
import type { RubricData } from '../../src/lib/domain/grading.js';

test('a saved section rubric opens its class grid, computes the total and exports the whole class', async ({
	page,
	context,
	app
}, info) => {
	await activate(page, app);
	const independentBefore = await app.call<RubricData>('read-independent-rubric');
	expect(independentBefore.results).toHaveLength(2);
	const contextId = crypto.randomUUID();
	const created = await context.request.post(app.origin + '/api/teaching/modules', {
		headers: { Origin: app.origin, 'Idempotency-Key': crypto.randomUUID() },
		data: {
			title: 'Intégration fictive · dossier et soutenance',
			description: '',
			objectives: [],
			sourcePath: '',
			preparation: { framing: '', nextSteps: '', sourceLinks: [] },
			resources: [],
			contexts: [{ id: contextId, classId: app.ids.currentClass, lessons: [] }]
		}
	});
	expect(created.status()).toBe(200);
	const module = (await created.json()) as { id: string };
	await page.goto(app.origin + '/enseignant/modules/' + module.id + '/bareme?retour=notation&contexte=' + contextId);
	await page.locator('#rubric-calculation').click();
	await expect(page.getByRole('heading', { name: 'Total du barème', exact: true })).toBeVisible();
	const section = rubricEditor(page);
	await expect(async () => {
		await page.getByRole('button', { name: 'Ajouter une section', exact: true }).first().click();
		await expect(section.getByLabel('Nom de la section', { exact: true })).toBeVisible({
			timeout: 1000
		});
	}).toPass({ timeout: 60000 });
	await section.getByLabel('Nom de la section', { exact: true }).fill('Dossier');
	await section.getByLabel('Libellé du critère 1', { exact: true }).fill('Analyse');
	await section.getByLabel('Maximum du critère 1 (pts)', { exact: true }).fill('35');
	await page.getByRole('button', { name: 'Ajouter une section', exact: true }).click();
	await section.getByLabel('Nom de la section', { exact: true }).fill('Soutenance');
	await section.getByLabel('Type de section', { exact: true }).selectOption('oral');
	await section.getByLabel('Libellé du critère 1', { exact: true }).fill('Présentation');
	await section.getByLabel('Maximum du critère 1 (pts)', { exact: true }).fill('60');
	await expect(page.getByRole('status', { name: 'Total des maxima', exact: true })).toHaveText('95 pts');
	const savedResponse = page.waitForResponse(
		(response) =>
			response.url().endsWith(`/modules/${module.id}/bareme?/saveRubric`) && response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Enregistrer le barème', exact: true }).first().click();
	const response = await savedResponse;
	expect(response.status()).toBe(200);
	expect(await response.json()).toMatchObject({ type: 'success', status: 200 });
	const rubric = await readFormActionReceipt<RubricData>(response);
	expect(rubric.assessments.map((item) => item.kind)).toEqual(['other', 'oral']);
	expect(rubric.assessments.map(({ lines }) => lines.map(({ maxPoints }) => maxPoints))).toEqual([[35], [60]]);
	expect(rubric.results[0].rule).toMatchObject({
		kind: 'weighted',
		sectionPoints: { quizMaxima: [] }
	});
	await page.getByRole('button', { name: 'Retour à la grille', exact: true }).click();
	await showGradingContext(page);
	await expect(page.getByLabel('Classe', { exact: true })).toHaveValue(app.ids.currentClass);
	await expect(page.getByLabel('Module', { exact: true })).toHaveValue(module.id);
	const exportPanel = page.getByRole('region', { name: 'Export PDF du module', exact: true });
	const exportSummary = classPdfTrigger(page);
	const downloadPdf = exportPanel.getByRole('button', { name: 'Télécharger le PDF', exact: true });
	const blockedDownload = classPdfPanel(page).getByRole('button', { name: 'Télécharger le PDF', exact: true });
	await expect(exportPanel).toContainText('0/12 étudiants');
	await exportSummary.click();
	await expect(blockedDownload).toBeDisabled();
	await closeClassPdf(page);
	for (const [index, studentId] of app.ids.students.entries()) {
		for (const [assessmentIndex, assessment] of rubric.assessments.entries()) {
			const saved = await context.request.patch(
				app.origin + '/api/teaching/contexts/' + contextId + '/students/' + studentId + '/assessments/' + assessment.id,
				{
					headers: { Origin: app.origin },
					data: {
						expectedRevision: 0,
						rubricRevision: rubric.module.revision,
						status: 'graded',
						submissionUrl: null,
						submittedAt: null,
						latenessDecision: 'automatic',
						scores: assessment.lines.map((line) => ({
							lineId: line.id,
							points: assessmentIndex === 0 ? 28 : 30
						}))
					}
				}
			);
			expect(saved.status()).toBe(200);
		}
		if (index === 0) {
			await page.reload();
			await expect(exportPanel).toContainText('1/12 étudiants');
			await exportSummary.click();
			await expect(blockedDownload).toBeDisabled();
			await closeClassPdf(page);
			if (info.project.name === 'mobile') {
				await expect(async () => {
					await gradingRows(page).first().getByRole('button').click();
					await expect(page.locator('#selected-student-summary')).toBeVisible({ timeout: 1000 });
				}).toPass({ timeout: 60000 });
			}
			await expect(page.locator('#selected-student-summary')).toContainText('12,2 /20');
		}
	}
	await page.reload();
	await expect(exportPanel).toContainText('12/12 étudiants');
	await expect(downloadPdf).toBeEnabled();
	await returnToGradingClass(page);
	await expect(async () => {
		await setGradingFilters(page, { search: 'Aline' });
		await expect(page.getByRole('status').filter({ hasText: /1 \/ 12 étudiants/ })).toBeVisible({
			timeout: 1000
		});
	}).toPass({ timeout: 15000 });
	if (info.project.name === 'mobile')
		await gradingRows(page).getByRole('button', { name: 'Aline Moreau', exact: true }).click();
	await expect(page.locator('#selected-student-summary')).toContainText('12,2 /20');
	await returnToGradingClass(page);
	await expect(page.getByRole('status').filter({ hasText: /1 \/ 12 étudiants/ })).toBeVisible();
	const downloadEvent = page.waitForEvent('download');
	await downloadPdf.click();
	const download = await downloadEvent;
	const path = info.outputPath('section-rubric-whole-class.pdf');
	await download.saveAs(path);
	await chmod(path, 0o600);
	const text = await readPdfText(path);
	for (const name of [
		'Aline Moreau',
		'Camille Demo',
		'Noé Petit',
		'Inès Durand',
		'Hugo Martin',
		'Léa Bernard',
		'Adam Caron',
		'Jade Laurent',
		'Maël Rivière',
		'Sarah Lopez',
		'Émile Roux',
		'Zoé Dupont'
	])
		expect(text).toContain(name);
	expect(text).toContain('12,2');
	expect(text).toContain('Dossier');
	expect(text).toContain('Soutenance');
	const independentAfter = await app.call<RubricData>('read-independent-rubric');
	expect(independentAfter.results).toEqual(independentBefore.results);
	expect(independentAfter.module.revision).toBe(independentBefore.module.revision);
	await page.screenshot({
		path: info.outputPath('section-rubric-in-class-grid.png'),
		fullPage: true,
		animations: 'disabled'
	});
});
