import { chmod } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { getDetailedCorrection, saveCorrection } from '../../src/lib/server/teaching/grading.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { readPdfText } from './support/pdf.js';
import {
	classPdfPanel,
	classPdfTrigger,
	closeClassPdf,
	setGradingFilters,
	showGradingContext
} from './support/grading.js';

test('full-class PDF includes all twelve names and results despite filtering, and blocks incomplete data @mobile', async ({
	app,
	page,
	browser
}, testInfo) => {
	await activate(page, app);
	const {
		currentContext: contextId,
		students: [studentId],
		project: assessmentId
	} = app.ids;
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		const db = createDatabase(client);
		const { rubric, student } = await getDetailedCorrection(db, contextId, studentId);
		const record = student.corrections.find((item) => item.assessmentId === assessmentId)!;
		await saveCorrection(db, contextId, studentId, assessmentId, {
			expectedRevision: record.revision,
			rubricRevision: rubric.module.revision,
			status: 'to_evaluate',
			submissionUrl: record.submissionUrl,
			submittedAt: record.submittedAt,
			latenessDecision: record.latenessDecision,
			scores: record.scores.map(({ lineId, points }) => ({ lineId, points }))
		});
	} finally {
		client.close();
	}
	const grid = app.origin + '/enseignant/notation?module=' + app.ids.module + '&contexte=' + app.ids.currentContext;
	await page.goto(grid);
	const exportPanel = page.getByRole('region', { name: 'Export PDF du module', exact: true });
	const details = classPdfPanel(page);
	const trigger = classPdfTrigger(page);
	const blockers = exportPanel.getByRole('link', { name: '8 corrections pour 4 étudiants', exact: true });
	await expect(blockers).toBeVisible();
	await trigger.click();
	const button = exportPanel.getByRole('button', { name: 'Télécharger le PDF', exact: true });
	await expect(details.getByRole('button', { name: 'Télécharger le PDF', exact: true })).toBeDisabled();
	const correction = details.getByRole('link', { name: /Ouvrir la correction de/ });
	await expect(correction).toHaveCount(1);
	const target = new URL((await correction.getAttribute('href'))!, page.url()).href;
	const ordinary = `${app.origin}/enseignant/notation/${contextId}/${studentId}`;
	expect(target).toBe(`${ordinary}?evaluation=${assessmentId}&file=blocages`);
	await closeClassPdf(page);
	await showGradingContext(page);
	await setGradingFilters(page, { search: 'zzzzzzz', filter: 'complete' });
	await expect(page.getByRole('status').filter({ hasText: /0 \/ 12 étudiants/ })).toBeVisible();
	await expect(blockers).toBeVisible();
	await trigger.click();
	expect(new URL((await correction.getAttribute('href'))!, page.url()).href).toBe(target);
	await closeClassPdf(page);
	const native = await browser.newContext({
		javaScriptEnabled: false,
		storageState: await page.context().storageState()
	});
	try {
		const nativePage = await native.newPage();
		await nativePage.goto(grid);
		const nativePanel = nativePage.getByRole('region', { name: 'Export PDF du module', exact: true });
		await nativePanel.locator('summary').click();
		const nativeLink = nativePanel.getByRole('link', { name: /Ouvrir la correction de/ });
		expect(new URL((await nativeLink.getAttribute('href'))!, nativePage.url()).href).toBe(target);
		await nativeLink.click();
		await expect(nativePage).toHaveURL(target);
		const assessment = nativePage.getByLabel('Évaluation', { exact: true });
		await expect(assessment).toHaveValue('1');
		await expect(nativePage.getByRole('heading', { name: /^Projet ·/ })).toBeVisible();
		await nativePage.goto(`${ordinary}?evaluation=${app.ids.secondModule}`);
		await expect(assessment).toHaveValue('0');
		await nativePage.goto(ordinary);
		await expect(assessment).toHaveValue('0');
	} finally {
		await native.close();
	}
	const incomplete = await page.request.get(
		app.origin + '/api/teaching/contexts/' + app.ids.currentContext + '/export'
	);
	expect(incomplete.status()).toBe(409);
	const roster = await app.call<{ names: string[]; results: string[] }>('complete-class');
	expect(roster.names).toHaveLength(12);
	await page.reload();
	await expect(button).toBeEnabled();
	await trigger.click();
	await expect(details).toBeVisible();
	await expect(correction).toHaveCount(0);
	await closeClassPdf(page);
	await showGradingContext(page);
	const module = page.getByRole('combobox', { name: 'Module', exact: true });
	const contextBounds = await module.boundingBox();
	const exportBounds = await exportPanel.boundingBox();
	expect(contextBounds!.y + contextBounds!.height).toBeLessThanOrEqual(exportBounds!.y);
	await setGradingFilters(page, { search: roster.names[0], filter: 'complete' });
	await expect(page.getByRole('status').filter({ hasText: /1 \/ 12 étudiants/ })).toBeVisible();
	const filterBounds = await page
		.getByRole(testInfo.project.name === 'mobile' ? 'button' : 'searchbox', {
			name: testInfo.project.name === 'mobile' ? 'Filtrer les étudiants' : 'Rechercher un étudiant',
			exact: true
		})
		.boundingBox();
	const filteredExportBounds = await exportPanel.boundingBox();
	// The module controls move to the left of the roster on wide screens.
	const above = filteredExportBounds!.y + filteredExportBounds!.height <= filterBounds!.y;
	const left = filteredExportBounds!.x + filteredExportBounds!.width <= filterBounds!.x;
	expect(above || left).toBe(true);
	await expect(exportPanel).toContainText('12/12 étudiants');
	await trigger.click();
	await expect(details).toContainText('Toute la classe, même avec une recherche ou un filtre.');
	await closeClassPdf(page);
	await expect(button).toBeEnabled();
	const downloaded = page.waitForEvent('download');
	await button.click();
	const download = await downloaded;
	const path = testInfo.outputPath('result.pdf');
	await download.saveAs(path);
	await chmod(path, 0o600);
	const text = await readPdfText(path);
	for (const name of roster.names) expect(text).toContain(name);
	for (const title of roster.results) expect(text).toContain(title);
	expect(text).toContain('Noé Petit');
	expect(text).not.toMatch(/PRIVATE_BROWSER_COMMENT_MARKER|private-submission-marker|Navigation|Authentification/);
});
