import { createClient } from '@libsql/client';
import { pathToFileURL } from 'node:url';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { fulfillFormAction } from './support/form-actions.js';

test('public quiz footers explain manual codes or offer optional signup @mobile', async ({ app, page }, info) => {
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 568 });
	const course = '/modules/' + app.ids.publicationContext;
	const directory = '/classes/' + app.ids.currentClass;
	const footer = page.getByRole('contentinfo');
	const checkDialog = async (enabled: boolean) => {
		const title = enabled ? 'Recevoir les notifications par e-mail' : 'Obtenir mon code de quiz';
		const trigger = footer.getByRole('button', { name: title, exact: true });
		await expect(trigger).toBeEnabled();
		await trigger.press('Enter');
		const dialog = page.getByRole('dialog', { name: title, exact: true });
		await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
		const submit = dialog.getByRole('button', { name: 'Enregistrer ma demande' });
		if (enabled) {
			const email = dialog.getByLabel('Adresse e-mail');
			await expect(email).toBeVisible();
			await expect(email).toHaveAttribute('placeholder', 'prenom.nom@school.example');
			const consent = dialog.getByRole('checkbox');
			await expect(consent).not.toBeChecked();
			await expect(consent).toHaveAttribute('required', '');
			await expect(
				dialog.getByText(/retirer votre accord à tout moment et recevoir vos codes en classe/)
			).toBeVisible();
			await expect(dialog.getByRole('link', { name: 'Politique de confidentialité' })).toBeVisible();
			await expect(submit).toBeEnabled();
			await email.fill('personal@example.test');
			await expect(dialog.locator('form:invalid')).toHaveCount(1);
			await consent.press('Space');
			await expect(dialog.locator('form:valid')).toHaveCount(1);
			if (info.project.name === 'mobile') {
				await page.setViewportSize({ width: 844, height: 390 });
				await submit.tap();
				const error = dialog.getByRole('alert');
				await expect(error).toBeFocused();
				await expect(error).toBeInViewport({ ratio: 1 });
				await expect(submit).toBeInViewport({ ratio: 1 });
				await expect(consent).toBeChecked();
				await page.setViewportSize({ width: 320, height: 568 });
			}
		} else {
			const notice = dialog.getByText(/^Votre enseignant vous remet votre code individuel\./);
			await expect(notice).toBeInViewport({ ratio: 1 });
			await expect(notice).toHaveText(
				'Votre enseignant vous remet votre code individuel. Les inscriptions aux notifications par e-mail sont désactivées.'
			);
			await expect(dialog.locator('form, input')).toHaveCount(0);
			await expect(submit).toHaveCount(0);
			await page.keyboard.press('Tab');
			await expect(dialog.getByRole('button', { name: 'Fermer la fenêtre' })).toBeFocused();
		}
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await expect(trigger).toBeFocused();
	};

	await page.goto(app.origin + course);
	await checkDialog(false);
	await page.goto(app.origin + directory);
	await checkDialog(false);

	// Only the demo enables signup on the server. Override just the UI flag on both client navigations.
	await page.route(
		(url) => url.origin === app.origin && [course, directory].some((path) => url.pathname === path + '/__data.json'),
		async (route) => {
			const response = await route.fetch();
			const payload = await response.json();
			const data = payload.nodes.at(-1).data;
			const signup = data[data[0].quizEmail];
			// SvelteKit's flattened data can share the false value with other fields.
			expect(data[signup.enabled]).toBe(false);
			signup.enabled = data.length;
			data.push(true);
			await route.fulfill({ response, json: payload });
		}
	);
	await page.route(app.origin + '/notifications/**', (route) =>
		fulfillFormAction(route, { status: 429, message: 'Patientez une minute avant de réessayer.' })
	);
	for (const path of [course, directory]) {
		await page.locator(`a[href="${path}"]`).press('Enter');
		await expect(page).toHaveURL(app.origin + path);
		await checkDialog(true);
	}
});

test('keeps email entry out of the teacher student forms @mobile', async ({ app, page }) => {
	await activate(page, app);
	page.setDefaultTimeout(15000);
	await page.goto(app.origin + '/enseignant/classes?classe=' + app.ids.currentClass);
	const first = page.getByRole('row').filter({ hasText: 'Aline Moreau' });
	await expect(first).toContainText('Adresse e-mail manquante');
	await expect(first).not.toContainText('Sans accord');
	await expect(first).not.toContainText('Repère');
	const edit = first.getByRole('button', { name: 'Modifier Aline Moreau' });
	const dialog = page.getByRole('dialog', { name: 'Modifier l’étudiant' });
	await edit.click();
	await expect(dialog.getByRole('textbox', { name: 'Nom complet' })).toBeVisible();
	await expect(dialog.getByLabel(/adresse e-mail/i)).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
	await page.getByRole('button', { name: 'Ajouter un étudiant', exact: true }).click();
	const add = page.getByRole('dialog', { name: 'Ajouter un étudiant' });
	await expect(add.getByRole('textbox', { name: 'Nom complet' })).toBeVisible();
	await expect(add.getByLabel(/adresse e-mail/i)).toHaveCount(0);
});

test('attaches a pending address from the student row @mobile', async ({ app, page }) => {
	await activate(page, app);
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	const email = 'personal@example.test';
	const other = 'other-class@example.test';
	try {
		for (const [classId, address] of [
			[app.ids.currentClass, email],
			[app.ids.oldClass, other]
		]) {
			await client.execute({
				sql: 'INSERT INTO quiz_email_request (id, class_id, email, version, disclosure, requested_at) VALUES (?, ?, ?, ?, ?, ?)',
				args: [crypto.randomUUID(), classId, address, 'quiz-email-v2', 'Fictional agreement', Date.now()]
			});
		}
	} finally {
		client.close();
	}
	await page.goto(app.origin + '/enseignant/classes?classe=' + app.ids.currentClass);
	const row = page.getByRole('row').filter({ hasText: 'Aline Moreau' });
	await expect(row).toContainText('Adresse e-mail manquante');
	const attach = row.getByRole('button', { name: 'Rattacher une adresse à Aline Moreau' });
	await expect(attach).toHaveText('');
	await expect(attach.locator('svg')).toBeVisible();
	const dialog = page.getByRole('dialog', { name: 'Rattacher une adresse' });
	const picker = dialog.getByLabel('Adresse à rattacher');
	await attach.click();
	await expect(picker).toBeFocused();
	await expect(dialog.getByLabel(/adresse e-mail/i)).toHaveCount(0);
	await expect(picker.getByRole('option', { name: other })).toHaveCount(0);
	// The cold Vite optimizer can reload the page after the first dialog render.
	await expect(async () => {
		if (await row.getByText(email, { exact: true }).isVisible()) return;
		if (!(await dialog.isVisible())) await attach.click({ timeout: 5000 });
		await picker.selectOption({ label: email }, { timeout: 5000 });
		await dialog.getByRole('button', { name: 'Rattacher l’adresse' }).click({ timeout: 5000 });
		await expect(row).toContainText(email, { timeout: 5000 });
	}).toPass({ timeout: 40000 });
	await expect(dialog).toHaveCount(0);
	await expect(row).not.toContainText('Accord à vérifier');
	await page.getByText('E-mails de quiz · 1 sur', { exact: false }).click();
	await page.getByRole('button', { name: 'Consulter les accords' }).click();
	await expect(page.getByRole('link', { name: 'Exporter les preuves JSON' })).toBeVisible();
});
