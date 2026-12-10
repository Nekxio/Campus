import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('navigation remains usable after student selection and document scrolling @mobile', async ({
	page,
	app
}, info) => {
	await app.call('complete-class');
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/notation?module=' + app.ids.module);
	await expect(page.getByRole('button', { name: 'Télécharger le PDF', exact: true })).toBeEnabled();
	const mobile = info.project.name === 'mobile';
	const students = page.locator(mobile ? '.mobile-grid .student-row' : '.desktop-grid tbody tr');
	const student = students.getByRole('button', { name: 'Camille Demo', exact: true });
	if (mobile) await student.tap();
	else await student.click();
	const summary = page.locator('#selected-student-summary');
	await expect(summary).toHaveAccessibleName('Bilan de Camille Demo');
	if (mobile) {
		await expect(summary).toBeFocused();
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Input.synthesizeScrollGesture', {
			x: 300,
			y: 300,
			yDistance: -1000,
			speed: 1200,
			gestureSourceType: 'touch'
		});
		await cdp.detach();
		await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
		const toggle = page.getByRole('button', { name: 'Ouvrir la navigation', exact: true });
		await expect(toggle).toBeInViewport();
		await toggle.tap();
		const dialog = page.getByRole('dialog', { name: 'Navigation principale', exact: true });
		await expect(dialog).toBeVisible();
		const close = dialog.getByRole('button', { name: 'Fermer le panneau', exact: true });
		await close.focus();
		await page.keyboard.press('Tab');
		await expect(dialog.locator(':focus')).toHaveCount(1);
		await close.press('Enter');
		await expect(dialog).toBeHidden();
		await expect(toggle).toBeFocused();
		await toggle.tap();
		await dialog.getByRole('link', { name: 'Classes', exact: true }).tap();
	} else {
		await page
			.getByRole('navigation', { name: 'Navigation principale' })
			.getByRole('link', { name: 'Classes', exact: true })
			.click();
	}
	await expect(page).toHaveURL(app.origin + '/enseignant/classes');
	await expect(page.getByRole('heading', { name: 'Mes classes', exact: true })).toBeVisible();
});
