import { expect, test } from './fixtures.js';
import { activate } from './support/auth.js';

test('a teacher filters the catalogue by class and resumes a course from the same shelf', async ({ page, app }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await activate(page, app);
	const destinations = page.getByRole('navigation', { name: 'Navigation principale', exact: true });
	await destinations.getByRole('link', { name: 'Mes cours', exact: true }).click();
	const shelf = page.getByRole('navigation', { name: 'Filtrer par classe' });
	const classChoice = shelf.getByRole('button', { name: 'B2 Demo', exact: true });
	await classChoice.click();
	await expect(classChoice).toHaveAttribute('aria-pressed', 'true');
	await page.getByRole('searchbox', { name: 'Rechercher un cours' }).fill('Application web');
	const course = page.getByRole('heading', { name: 'Application web · démo', exact: true }).getByRole('link');
	await course.click();
	await expect(page).toHaveURL(new RegExp('/enseignant/modules/' + app.ids.module + '/atelier'));
	await page.goBack();
	await expect(page.getByRole('searchbox', { name: 'Rechercher un cours' })).toHaveValue('Application web');
	await expect(classChoice).toHaveAttribute('aria-pressed', 'true');
	await page.getByRole('button', { name: 'Réinitialiser les filtres' }).press('Enter');
	await expect(page.getByRole('searchbox', { name: 'Rechercher un cours' })).toBeFocused();
	await expect(page.getByRole('searchbox', { name: 'Rechercher un cours' })).toHaveValue('');
	await expect(shelf.getByRole('button', { name: 'Toutes les classes' })).toHaveAttribute('aria-pressed', 'true');
});
