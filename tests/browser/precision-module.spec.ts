import type { Page } from '@playwright/test';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';

const openSection = async (page: Page, value: string, label: string) => {
	const select = page.getByLabel('Section du module', { exact: true });
	if (await select.isVisible()) await select.selectOption(value);
	else await page.getByRole('tab', { name: label, exact: false }).click();
};

test('student content keeps supports and exercises separate and saves the exercise correction @mobile', async ({
	app,
	page
}) => {
	await activate(page, app);
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.module}?classe=${app.ids.currentClass}&contexte=${app.ids.currentContext}`
	);
	await readyModuleEditor(page);
	await openSection(page, 'resources', 'Contenu étudiant');
	await expect(page.getByRole('tabpanel', { name: 'Contenu étudiant', exact: false })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Contenu étudiant', exact: true })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Supports et liens', exact: true })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Consignes et exercices', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Ajouter un support', exact: true }).click();
	await expect(page.getByLabel('Type de lien', { exact: true }).last().locator('option:checked')).toHaveText(
		'Ressource complémentaire'
	);
	await page.getByLabel('Intitulé', { exact: true }).last().fill('Support fictif conservé');
	await page.getByLabel('Lien HTTPS', { exact: true }).last().fill('https://example.test/support');
	await page.getByRole('button', { name: 'Ajouter un exercice non noté', exact: true }).click();
	await page.getByLabel('Titre de l’exercice', { exact: true }).last().fill('Exercice fictif conservé');
	const correction = page.getByRole('textbox', { name: /^Corrigé librement accessible/ }).last();
	await correction.fill('Correction publique fictive');
	await page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first().click();
	await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
	await page.reload();
	await expect(correction).toHaveValue('Correction publique fictive');
	await expect(page.getByLabel('Lien HTTPS', { exact: true }).last()).toHaveValue('https://example.test/support');
});
