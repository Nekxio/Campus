import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('profile can reassert the original name after an edited in-flight save loses its response', async ({
	page,
	app
}) => {
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/compte');
	const name = page.getByRole('textbox', { name: 'Nom et prénom', exact: true });
	const save = page.getByRole('button', { name: 'Enregistrer', exact: true });
	await expect(page.locator('#profile-form')).toHaveAttribute('data-enhanced', 'true');
	const initial = await name.inputValue();
	let releaseResponse = () => {};
	const responseGate = new Promise<void>((resolve) => {
		releaseResponse = resolve;
	});
	let persisted = false;
	const endpoint = '**/enseignant/compte?/updateProfile';
	await page.route(endpoint, async (route) => {
		const response = await route.fetch();
		expect(response.status()).toBe(200);
		persisted = true;
		await responseGate;
		await route.abort('failed');
	});
	await name.fill('Nom fictif dont la réponse sera perdue');
	await save.click();
	await expect.poll(() => persisted).toBe(true);
	await expect(page.getByRole('button', { name: 'Enregistrement…', exact: true })).toBeDisabled();
	await name.fill(initial);
	releaseResponse();
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(name).toHaveValue(initial);
	await expect(save).toBeEnabled();
	await page.unroute(endpoint);
	await save.click();
	await expect(page.getByText('Votre nom a été enregistré.', { exact: true })).toBeVisible();
	await expect(save).toBeDisabled();
	await page.reload();
	await expect(name).toHaveValue(initial);
	await expect(save).toBeDisabled();
});
