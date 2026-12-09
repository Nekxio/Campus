import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { classPdfPanel, classPdfTrigger, closeClassPdf } from './support/grading.js';

test('class PDF stays compact through student round trips and exposes a ready download', async ({
	page,
	app
}, info) => {
	await activate(page, app);
	const destination = `${app.origin}/enseignant/notation?module=${app.ids.module}`;
	await page.goto(destination);
	const region = page.getByRole('region', { name: 'Export PDF du module', exact: true });
	const details = classPdfPanel(page);
	const trigger = classPdfTrigger(page);
	await expect(trigger).toContainText('Indisponible');
	await expect(details).toBeHidden();
	await trigger.focus();
	await page.keyboard.press('Enter');
	await expect(details).toBeVisible();
	await expect(details.getByRole('button', { name: 'Télécharger le PDF', exact: true })).toBeDisabled();
	await expect(details).toContainText(/résultat|évaluation/);
	await closeClassPdf(page);
	await page.goto(`${destination}&etudiant=${app.ids.students[1]}`);
	await page.getByRole('link', { name: 'Ouvrir la correction détaillée', exact: true }).click();
	await expect(page).toHaveURL(new RegExp(app.ids.students[1]));
	await page.getByRole('link', { name: 'Retour à la grille', exact: true }).click();
	await expect(details).toBeHidden();
	if (info.project.name === 'mobile') {
		await page.getByRole('button', { name: 'Retour à la classe', exact: true }).click();
		await expect(details).toBeHidden();
	}
	await app.call('complete-class');
	await page.reload();
	await expect(trigger).toContainText('Disponible');
	await expect(details).toBeHidden();
	const download = region.getByRole('button', { name: 'Télécharger le PDF', exact: true });
	await expect(download).toBeEnabled();
	for (const width of info.project.name === 'mobile' ? [375, 390] : [1280, 1728]) {
		await page.setViewportSize({ width, height: width < 1000 ? 667 : 851 });
		for (const theme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
			await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
			await page.screenshot({
				path: info.outputPath(`grid-${width}-${theme}.png`),
				fullPage: true
			});
		}
	}
	const file = page.waitForEvent('download');
	await download.click();
	await file;
});
