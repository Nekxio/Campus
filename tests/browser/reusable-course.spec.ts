import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import type { ModuleDetail } from '../../src/lib/teaching/types.js';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionReceipt } from './support/form-actions.js';
import { toDateInput } from '../../src/lib/teaching/calendar.js';

const save = async (page: Page) => {
	const response = page.waitForResponse((r) => r.url().endsWith('?/saveModule') && r.request().method() === 'POST');
	await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
	const result = await response;
	expect(result.status()).toBe(200);
	const saved = await readFormActionReceipt<ModuleDetail>(result);
	await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
	return saved;
};

test('previews and shifts a private progression without changing calendar labels @mobile', async ({
	page,
	app
}, info) => {
	if (info.project.name === 'mobile') await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
	await activate(page, app);
	const path = app.origin + '/enseignant/modules/' + app.ids.publicationModule;
	const openSection = async (section: 'planning' | 'resources', tab: string) => {
		await page.goto(path);
		await readyModuleEditor(page);
		const nav = page.getByLabel('Section du cours', { exact: true });
		if (await nav.isVisible()) await nav.selectOption(section);
		else await page.getByRole('tab', { name: tab }).click();
	};
	const openPlanning = () => openSection('planning', 'Classe et planning');
	await openSection('resources', 'Contenu étudiant');
	await page.getByRole('button', { name: 'Ajouter un exercice non noté' }).click();
	const exerciseTitle = 'Atelier de navigation';
	await page.getByLabel('Titre de l’exercice', { exact: true }).fill(exerciseTitle);
	const withExercise = await save(page);
	const exerciseId = withExercise.studentContent?.exercises.find((e) => e.title === exerciseTitle)?.id;
	expect(exerciseId).toBeDefined();
	await openPlanning();
	const add = page.getByRole('button', { name: 'Ajouter à la progression' });
	const now = Date.now();
	for (let i = 1; i <= 2; i++) {
		await add.click();
		await page
			.locator('[id^="step-"]')
			.filter({ visible: true })
			.last()
			.fill('Atelier ' + i);
	}
	const support = 'Diaporama du module · démo';
	const resource = page.getByRole('checkbox', { name: support, exact: true });
	const exercise = page.getByRole('checkbox', { name: exerciseTitle, exact: true });
	const contents = page.locator('summary').filter({ hasText: 'pour la séance 1' });
	await contents.click();
	await resource.click();
	await expect(resource).toBeChecked();
	await exercise.check();
	await contents.click();
	await expect(contents).toContainText('Contenus associés · 2');
	for (let i = 1; i <= 3; i++) {
		await page.getByRole('button', { name: 'Ajouter une séance', exact: true }).click();
		await page
			.getByLabel('Intitulé de la séance', { exact: true })
			.last()
			.fill('Créneau ' + i);
		const start = now + i * 86400000;
		await page
			.getByLabel('Début', { exact: true })
			.last()
			.fill(toDateInput(new Date(start).toISOString()));
		await page
			.getByLabel('Fin', { exact: true })
			.last()
			.fill(toDateInput(new Date(start + 3600000).toISOString()));
	}
	const first = page.getByLabel('Créneau de la séance 1');
	await expect(first.getByRole('option')).toHaveCount(4);
	await first.selectOption({ index: 1 });
	await page.getByRole('button', { name: 'Répartir la suite' }).click();
	await expect(page.getByText('Vérifier la répartition')).toBeVisible();
	await page.getByRole('button', { name: 'Annuler la répartition' }).click();
	await expect(first).toHaveValue('');
	await first.selectOption({ index: 3 });
	await page.getByRole('button', { name: 'Répartir la suite' }).click();
	await expect(page.getByText('1 séance reste à planifier.')).toBeVisible();
	await first.selectOption({ index: 2 });
	await page.getByRole('button', { name: 'Répartir la suite' }).click();
	await expect(page.getByText(/→ Atelier 2/)).toBeVisible();
	const apply = page.getByRole('button', { name: 'Appliquer au planning' });
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await apply.click();
	await expect(page.getByText('Vérifier la répartition')).toHaveCount(0);
	const saved = await save(page);
	const steps = saved.preparation.progression!;
	expect(steps.map((s) => s.title)).toEqual(['Atelier 1', 'Atelier 2']);
	const savedSupport = saved.resources.find((r) => r.label === support)!;
	expect(steps[0].resourceIds).toEqual([savedSupport.id]);
	const dates = saved.contexts[0].lessons.filter((l) => l.title.startsWith('Créneau '));
	expect(dates.map((l) => l.stepId)).toEqual([undefined, steps[0].id, steps[1].id]);
	expect(dates[1].exerciseIds).toEqual([exerciseId]);
	await openPlanning();
	await expect(page.getByText('Progression · Atelier 1', { exact: true })).toBeVisible();
	await contents.click();
	await expect(resource).toBeChecked();
	await exercise.uncheck();
	await page.getByRole('button', { name: 'Annuler la répartition' }).click();
	await expect(exercise).toBeChecked();
	await exercise.uncheck();
	await apply.click();
	const updated = await save(page);
	expect(updated.preparation.progression![0].exerciseIds).toEqual([]);
	expect(updated.contexts[0].lessons.find((l) => l.id === dates[1].id)?.exerciseIds ?? []).toEqual([]);
	await page.goto(
		path + '/atelier?rubrique=supports&contexte=' + app.ids.publicationContext + '&seance=' + dates[1].id
	);
	await expect(page.getByRole('heading', { name: 'Atelier 1', exact: true })).toBeVisible();
	const slides = page.getByRole('link', { name: /Diaporama du module/ });
	await expect(slides).toHaveAttribute('href', savedSupport.url);
	await expect(slides).toHaveAttribute('target', '_blank');
	await expect(page.getByRole('link', { name: /Consigne du projet/ })).toHaveAttribute('href', /section=resources#/);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('keeps work private until review, attaches the existing deadline and practices offline @mobile', async ({
	page,
	app,
	browser
}) => {
	await activate(page, app);
	const path = app.origin + '/enseignant/modules/' + app.ids.publicationModule;
	const review = path + '/publication?contexte=' + app.ids.publicationContext;
	const publicPath = app.origin + '/modules/' + app.ids.publicationContext;
	const approve = page.getByRole('button', { name: 'Approuver les contenus et activer la diffusion' }).first();
	const pause = page.getByRole('button', { name: 'Passer en brouillon' });
	await page.goto(review);
	await approve.click();
	await expect(pause).toBeEnabled();
	await pause.click();
	await expect(approve).toBeEnabled();
	await page.goto(path + '?section=resources');
	await readyModuleEditor(page);
	const nav = page.getByLabel('Section du cours', { exact: true });
	if (await nav.isVisible()) await nav.selectOption('resources');
	else await page.getByRole('tab', { name: /^Contenu étudiant/ }).click();
	await page.getByRole('button', { name: 'Préparer un travail' }).click();
	const title = 'Maquette d’une médiathèque';
	await page.getByLabel('Sujet du travail', { exact: true }).fill(title);
	await page.getByLabel(/^Consignes du travail/).fill('Préparez les écrans de consultation.');
	await page.getByLabel(/^Livrables attendus/).fill('Une maquette mobile et un prototype.');
	await page.getByLabel(/^Critères d’évaluation/).fill('Navigation au clavier.');
	await page.getByLabel(/^Lien de dépôt externe/).fill('https://example.test/depot');
	const draft = await save(page);
	expect(draft.preparation.workDrafts?.[0].title).toBe(title);
	expect(draft.studentContent?.dossiers ?? []).toHaveLength(0);
	const evaluation = page.getByLabel('Évaluation pour le travail 1');
	await evaluation.selectOption({ label: 'Projet' });
	await page.getByRole('button', { name: 'Créer la fiche du dossier' }).click();
	await page.getByRole('button', { name: 'Ajouter un exercice non noté' }).click();
	await page.getByLabel('Titre de l’exercice', { exact: true }).fill('Mise en pratique');
	await page.getByText(/^Quiz d’entraînement · 0/).click();
	await page.getByRole('button', { name: 'Ajouter une question', exact: true }).click();
	await page.getByLabel('Énoncé de la question', { exact: true }).fill('Quelle balise crée un lien ?');
	await page.getByLabel('Bonne réponse', { exact: true }).fill('<a>');
	await page.getByLabel('Autre choix 1', { exact: true }).fill('<span>');
	await page.getByRole('button', { name: 'Ajouter un choix' }).click();
	await page.getByLabel('Autre choix 2', { exact: true }).fill('<p>');
	await page.getByLabel('Explication après la réponse', { exact: true }).fill('Un lien utilise un attribut href.');
	const deadlineLink = page.getByRole('link', { name: 'Barème et échéance' });
	await expect(deadlineLink).toHaveAttribute('href', /#deadline-.*-due/);
	let blockedDuringSave = false;
	await page.route(
		path + '?/saveModule',
		async (route) => {
			blockedDuringSave = await deadlineLink.isDisabled();
			await route.continue();
		},
		{ times: 1 }
	);
	const saved = await save(page);
	expect(blockedDuringSave).toBe(true);
	expect(saved.preparation.workDrafts ?? []).toEqual([]);
	const id = saved.studentContent!.exercises[0].id;
	const assessment = saved.studentContent!.dossiers![0].assessmentId;
	await deadlineLink.click();
	const due = page.locator('#deadline-' + app.ids.publicationContext + '-' + assessment + '-due');
	await expect(due).toBeInViewport();
	const futureDate = toDateInput(new Date(Date.now() + 7 * 86400000).toISOString());
	await due.fill(futureDate);
	const submit = page.getByRole('button', { name: 'Enregistrer le barème', exact: true }).first();
	await submit.click();
	await expect(submit).toHaveCount(0);
	await page.goto(app.origin + '/');
	await page
		.getByRole('link', { name: /Projet.*publication démo/ })
		.filter({ has: page.locator('time') })
		.click();
	await expect(due).toBeInViewport();
	await expect(due).toHaveValue(futureDate);
	const student = await browser.newContext({ viewport: page.viewportSize() });
	try {
		const before = await (await student.request.get(publicPath)).text();
		expect(before).not.toContain('médiathèque');
		expect(before).not.toContain('attribut href');
		await page.goto(review);
		await approve.click();
		await expect(pause).toBeEnabled();
		const read = await student.newPage();
		await read.goto(app.origin + '/classes/' + app.ids.currentClass);
		const upcoming = read.getByRole('region', { name: 'Prochaines échéances' });
		await expect(upcoming).toBeVisible();
		await upcoming.getByRole('link', { name: /Projet/ }).click();
		await expect(read).toHaveURL(publicPath + '?tab=dossiers&dossier=' + assessment + '&section=remise');
		await expect(read.getByText('Une maquette mobile et un prototype.', { exact: false }).first()).toBeVisible();
		await expect(read.getByRole('link', { name: /Ouvrir le devoir/ }).first()).toHaveAttribute(
			'href',
			'https://example.test/depot'
		);
		await read.goto(publicPath + '?tab=supports&atelier=' + id, { waitUntil: 'networkidle' });
		const activity = read.getByRole('region', { name: 'Quiz d’entraînement' });
		const requests: string[] = [];
		read.on('request', (r) => requests.push(r.url()));
		await student.setOffline(true);
		await activity.getByRole('button', { name: 'Commencer l’entraînement' }).click();
		await activity.getByRole('button', { name: '<span>' }).click();
		await expect(activity.getByText('Réponse attendue · <a>')).toBeVisible();
		await expect(activity.getByText('Un lien utilise un attribut href.')).toBeVisible();
		await activity.getByRole('button', { name: 'Recommencer' }).click();
		await activity.getByRole('button', { name: '<a>' }).click();
		await expect(activity.getByText('1 bonne réponse sur 1')).toBeVisible();
		expect(requests).toEqual([]);
		expect(await read.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	} finally {
		await student.close();
	}
});

test('exports one saved assessment without private fields and hides the export while editing', async ({
	page,
	app,
	context
}) => {
	await activate(page, app);
	await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: app.origin });
	await page.goto(
		app.origin +
			'/enseignant/notation/' +
			app.ids.currentContext +
			'/' +
			app.ids.students[0] +
			'?evaluation=' +
			app.ids.project
	);
	await expect(page.getByRole('button', { name: 'Enregistrer Projet', exact: true })).toBeVisible();
	if (!(await page.getByRole('region', { name: 'Détails du bilan' }).isVisible()))
		await page.getByRole('button', { name: /Détails du bilan/ }).click();
	await page.getByText('Retour individuel · Projet', { exact: true }).click();
	const output = page.locator('[data-feedback]');
	await expect(output).toContainText('Navigation');
	const text = await output.innerText();
	expect(text).not.toMatch(/https:|commentaire privé|Quiz · /i);
	await page.getByRole('button', { name: 'Copier le retour' }).click();
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Télécharger le texte' }).click();
	const file = await download;
	expect(file.suggestedFilename()).toContain('Projet.txt');
	expect(await file.failure()).toBeNull();
	expect(await readFile(await file.path(), 'utf8')).toBe(text);
	await page.getByLabel(/^Navigation(?: \(optionnel\))?$/).fill('');
	await expect(output).toHaveCount(0);
});
