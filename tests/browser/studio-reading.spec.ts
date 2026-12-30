import { test, expect } from './fixtures.js';

test('students can filter published modules and recover an empty search', async ({ app, page }, info) => {
	await page.goto(`${app.origin}/classes/${app.ids.currentClass}`);
	await expect(page.getByRole('banner')).not.toContainText('B2 Demo');
	const courses = page.getByRole('link', { name: /^Ouvrir le cours/ });
	const count = await courses.count();
	expect(count).toBeGreaterThan(0);
	const search = page.getByRole('searchbox', { name: 'Rechercher un cours' });
	const results = page.getByRole('status', { name: 'Résultats de la recherche', exact: true });
	await expect(results).toHaveText(`${count} cours affiché${count > 1 ? 's' : ''} sur ${count}`);
	await search.fill('Sans correspondance fictive');
	await expect(page.getByRole('heading', { name: 'Aucun cours trouvé', exact: true })).toBeVisible();
	await expect(courses).toHaveCount(0);
	await expect(results).toHaveText(`0 cours affiché sur ${count}`);
	await page.getByRole('button', { name: 'Afficher tous les cours', exact: true }).click();
	await expect(courses).toHaveCount(count);
	await expect(search).toBeFocused();
	await expect(page.getByRole('heading', { name: 'B2 Demo', exact: true })).toBeVisible();
	await page.screenshot({ path: info.outputPath('public-directory.png'), fullPage: true });
	await expect(results).toHaveCSS('clip-path', 'inset(50%)');
	await expect(page.getByText('Ouvrir le cours', { exact: true })).toHaveCount(0);
	const firstCourse = courses.first();
	await expect(firstCourse.locator('.module-description')).toHaveCSS('-webkit-line-clamp', '2');
	await search.fill('demo web');
	await expect(firstCourse).toBeVisible();
	const cardCorner = { position: { x: 8, y: 8 } };
	if (info.project.name === 'mobile') await firstCourse.tap(cardCorner);
	else await firstCourse.click(cardCorner);
	await expect(page.getByRole('banner')).toContainText('B2 Demo');
	await page.goBack();
	await expect(search).toHaveValue('demo web');
	await expect(firstCourse).toBeVisible();
});

test('student course navigation stays compact on mobile and retains all four sections @mobile', async ({
	app,
	page
}) => {
	await page.goto(`${app.origin}/modules/${app.ids.publicationContext}`);
	const trigger = page.getByRole('button', { name: /^Changer de rubrique :/ });
	const dialog = page.getByRole('dialog', { name: 'Contenu du cours', exact: true });
	const section = page.getByRole('region', { name: 'Ressources complémentaires', exact: true });
	for (const width of [320, 390, 810]) {
		await page.setViewportSize({ width, height: 900 });
		await expect(trigger).toBeVisible();
		await expect(page.getByRole('tablist')).toHaveCount(0);
		const triggerBox = await trigger.boundingBox();
		if (!triggerBox) throw new Error('The compact course navigation is missing.');
		expect(triggerBox.height).toBeGreaterThanOrEqual(44);
		expect(triggerBox.height).toBeLessThanOrEqual(56);
		await expect(async () => {
			await trigger.click();
			await expect(dialog).toBeVisible({ timeout: 1000 });
		}).toPass();
		const choices = dialog.getByRole('navigation', { name: 'Rubriques du cours', exact: true });
		const buttons = choices.getByRole('button');
		await expect(buttons).toHaveText([
			'Supports du cours',
			'Quiz',
			'Dossiers et remises',
			'Ressources complémentaires'
		]);
		const bounds = await choices.boundingBox();
		if (!bounds) throw new Error('The course section list is missing.');
		for (const button of await buttons.all()) {
			const box = await button.boundingBox();
			if (!box) throw new Error('A course section is missing.');
			expect(box.x, `${await button.innerText()} starts inside the navigation at ${width}px`).toBeGreaterThanOrEqual(
				bounds.x - 1
			);
			expect(box.x + box.width, `${await button.innerText()} is fully visible at ${width}px`).toBeLessThanOrEqual(
				Math.min(bounds.x + bounds.width, width) + 1
			);
			expect(box.height).toBeGreaterThanOrEqual(48);
		}
		await buttons.last().focus();
		await page.keyboard.press('Enter');
		await expect(dialog).toHaveCount(0);
		await expect(section).toBeFocused();
		await expect(section.getByRole('heading', { name: 'Ressources complémentaires', exact: true })).toBeInViewport();
		await expect(trigger).toHaveText('Ressources complémentaires');
		await trigger.click();
		await expect(dialog).toBeVisible();
		await expect(buttons.last()).toHaveAttribute('aria-current', 'location');
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await expect(trigger).toBeFocused();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	}
	await trigger.click();
	await expect(dialog).toBeVisible();
	for (const width of [1024, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		await expect(dialog).toHaveCount(0);
		await expect(trigger).toBeHidden();
		const tabs = page.getByRole('tablist', { name: 'Contenu du cours', exact: true });
		await expect(tabs).toHaveAttribute('aria-orientation', 'vertical');
		await expect(tabs.getByRole('tab')).toHaveCount(4);
		await expect(tabs.getByRole('tab', { name: 'Ressources complémentaires', exact: true })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(page.getByRole('tabpanel')).toHaveAccessibleName('Ressources complémentaires');
	}
});
