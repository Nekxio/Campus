import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { seedOralDefense } from '../../src/lib/server/db/testing/oral-defense-fixtures.js';
import { getOralWorkspace, saveOralSchedule } from '../../src/lib/server/teaching/oral-defense.js';
import { saveCorrection } from '../../src/lib/server/teaching/grading.js';
import { readFormActionCommand, submitWithDelayedReceipt } from './support/form-actions.js';
import type { OralGradeCommand } from '../../src/lib/domain/oral-defense.js';
import { assessments, rubricLines } from '../../src/lib/server/db/schema.js';
import { eq } from 'drizzle-orm';

test.afterEach(async ({ page }) => {
	expect((await page.pageErrors()).map((error) => error.message)).toEqual([]);
});

test('offers each active oral by title and opens the module rubric when none remain', async ({ app, page }) => {
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		const db = createDatabase(client);
		const f = await seedOralDefense(db);
		const query = new URLSearchParams({
			annee: f.academicYear,
			classe: f.classId,
			module: f.moduleId,
			contexte: f.contextId
		});
		await activate(page, app);
		await page.goto(`${app.origin}/enseignant/notation?${query}`);
		const section = page.getByRole('region', { name: 'Soutenance', exact: true });
		for (const assessment of [f.oral, f.formative]) {
			await expect(section.getByRole('link', { name: assessment.title, exact: true })).toHaveAttribute(
				'href',
				`/enseignant/notation/${f.contextId}/soutenance/${assessment.id}`
			);
		}
		await db.update(assessments).set({ retiredAt: new Date() }).where(eq(assessments.moduleId, f.moduleId));
		await page.reload();
		await section.getByRole('link', { name: 'Ajouter une soutenance au barème' }).click();
		await expect(page).toHaveURL(
			(url) =>
				url.pathname === `/enseignant/modules/${f.moduleId}/bareme` && url.searchParams.get('contexte') === f.contextId
		);
	} finally {
		client.close();
	}
});

test('keeps a conflicting oral draft until the teacher chooses which scores to save', async ({ app, page }) => {
	page.setDefaultTimeout(15000);
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		const db = createDatabase(client);
		const f = await seedOralDefense(db);
		const student = f.members[0];
		const url =
			app.origin + '/enseignant/notation/' + f.contextId + '/soutenance/' + f.oral.id + '?etudiant=' + student.id;
		const privatePage = await page.request.get(url, { maxRedirects: 0 });
		expect(privatePage.status()).toBe(303);
		expect(privatePage.headers().location).toBe('/connexion');
		await activate(page, app);
		await page.goto(url);
		const points = page.getByRole('textbox', { name: 'Alix · Démonstration', exact: true });
		await points.fill('2');
		await page.getByRole('link', { name: 'Notation', exact: true }).last().click();
		await page.getByRole('button', { name: 'Continuer le passage' }).click();
		await expect(points).toHaveValue('2');
		await saveCorrection(db, f.contextId, student.id, f.oral.id, {
			expectedRevision: 0,
			rubricRevision: f.rubricRevision,
			status: 'to_evaluate',
			scores: f.oral.lines.map((line, i) => ({ lineId: line.id, points: i === 0 ? 4 : i === 1 ? 3 : null })),
			submittedAt: null,
			submissionUrl: null,
			latenessDecision: 'automatic'
		});
		const save = page.getByRole('button', { name: 'Enregistrer pour y revenir', exact: true });
		await save.click();
		await expect(points).toHaveValue('2');
		await page.getByRole('button', { name: 'Actualiser et comparer' }).click();
		await expect(page.getByText('Votre saisie · 2', { exact: true })).toBeVisible();
		await expect(page.getByText('Version enregistrée · 4', { exact: true })).toBeVisible();
		await page.getByRole('radio', { name: 'Garder ma saisie' }).check();
		await page.getByRole('button', { name: 'Reprendre avec la version actuelle' }).click();
		await expect(points).toHaveValue('2');
		await expect(page.getByRole('textbox', { name: 'Alix · Choix techniques' })).toHaveValue('3');
		await save.click();
		await expect(page.getByRole('heading', { name: 'Choisir un passage' })).toBeFocused();
		const current = await getOralWorkspace(db, f.contextId, f.oral.id, [student.id]);
		expect(current.participants[0].scores.map((score) => score.points)).toEqual([2, 3, null]);
		expect(current.participants[0].revision).toBe(2);
		await page.getByRole('button', { name: 'Planning indicatif', exact: true }).click();
		await page.getByRole('button', { name: 'Ajouter une date' }).click();
		const start = page.getByLabel('Début de la séance');
		await start.fill('2026-12-01T09:30');
		await saveOralSchedule(db, app.ids.teacher, f.contextId, f.oral.id, {
			requestId: crypto.randomUUID(),
			expectedRevision: 0,
			contextRevision: f.contextRevision,
			sessions: []
		});
		await page.getByRole('button', { name: 'Enregistrer le planning' }).click();
		const compare = page.getByRole('button', { name: 'Comparer avec le planning enregistré' });
		await expect(compare).toBeEnabled();
		await db.update(assessments).set({ retiredAt: new Date() }).where(eq(assessments.id, f.oral.id));
		await compare.click();
		await expect(page.getByText(/Cette soutenance est indisponible pour cette classe/)).toBeVisible();
		await expect(start).toHaveValue('2026-12-01T09:30');
	} finally {
		client.close();
	}
});

test('grades a freely chosen pair, preserves an invalid draft and zero, then resumes one student', async ({
	app,
	page
}, info) => {
	page.setDefaultTimeout(15000);
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		const db = createDatabase(client);
		const f = await seedOralDefense(db, 30);
		const longCriterion = 'Argumentation' + 'interdisciplinaire'.repeat(7);
		await db.update(rubricLines).set({ label: longCriterion }).where(eq(rubricLines.id, f.oral.lines[2].id));
		await activate(page, app);
		await page.goto(
			app.origin +
				'/enseignant/notation?classe=' +
				f.classId +
				'&module=' +
				f.moduleId +
				'&contexte=' +
				f.contextId +
				'&annee=' +
				f.academicYear
		);
		await page.getByRole('link', { name: 'Oral de projet', exact: true }).click();
		const search = page.locator('#oral-search');
		const alix = page.getByRole('checkbox', { name: 'Alix', exact: true });
		await expect(alix).toBeEnabled();
		await alix.check();
		await search.fill('Noé');
		await expect(page.getByText('1 hors recherche', { exact: false })).toContainText('Alix');
		await page.getByRole('button', { name: 'Effacer la sélection' }).click();
		await expect(search).toBeFocused();
		await expect(page.getByRole('button', { name: 'Ouvrir le passage' })).toBeDisabled();
		await search.fill('');
		await expect(alix).not.toBeChecked();
		const choose = async (names: string[]) => {
			for (const name of names) {
				const member = page.getByRole('checkbox', { name, exact: true });
				await expect(member).toBeEnabled();
				await member.focus();
				await page.keyboard.press('Space');
				await expect(member).toBeChecked();
			}
			await page.getByRole('button', { name: 'Ouvrir le passage', exact: true }).press('Enter');
		};
		await choose(['Alix', 'Noé']);
		const point = (name: string, line: string) => page.getByRole('textbox', { name: name + ' · ' + line, exact: true });
		const group = page.getByRole('button', { name: 'Grille du groupe', exact: true });
		const single = page.getByRole('button', { name: 'Fiche par étudiant', exact: true });
		if (info.project.name === 'mobile') await expect(point('Alix', 'Démonstration')).toBeInViewport();
		const switchPassage = page.getByRole('button', { name: 'Changer de passage', exact: true });
		const scoring = page.locator('#oral-passage-form');
		const position = await scoring.boundingBox();
		await switchPassage.click();
		const chooser = page.getByRole('dialog', { name: 'Choisir un autre passage', exact: true });
		await expect(chooser.getByRole('checkbox', { name: 'Alix', exact: true })).toBeChecked();
		expect(await scoring.boundingBox()).toEqual(position);
		await page.keyboard.press('Escape');
		await expect(chooser).toBeHidden();
		await expect(switchPassage).toBeFocused();
		const originalSize = page.viewportSize()!;
		await page.setViewportSize({ width: 320, height: 844 });
		for (const colorScheme of ['dark', 'light'] as const) {
			await page.emulateMedia({ colorScheme });
			await expect(single).toHaveAttribute('aria-pressed', 'true');
			await expect(point('Alix', 'Démonstration')).toBeInViewport();
			await expect(point('Alix', longCriterion)).toBeVisible();
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		}
		await page.setViewportSize(originalSize);
		await group.click();
		await point('Alix', 'Démonstration').fill('7');
		await single.click();
		await expect(point('Alix', 'Démonstration')).toHaveValue('7');
		await expect(point('Alix', 'Démonstration')).toHaveAttribute('aria-invalid', 'true');
		await switchPassage.click();
		await chooser.getByRole('checkbox', { name: 'Noé', exact: true }).uncheck();
		await chooser.getByRole('button', { name: 'Ouvrir le passage', exact: true }).click();
		const leave = page.getByRole('alertdialog', { name: 'Quitter ce passage ?', exact: true });
		await leave.getByRole('button', { name: 'Continuer le passage', exact: true }).click();
		await page.keyboard.press('Escape');
		await expect(chooser).toBeHidden();
		await expect(point('Alix', 'Démonstration')).toHaveValue('7');
		await group.click();
		await point('Alix', 'Démonstration').fill('0');
		await page.getByLabel('Points communs', { exact: true }).fill('3');
		await page.getByRole('button', { name: 'Appliquer au groupe' }).click();
		await expect(point('Alix', 'Démonstration')).toHaveValue('0');
		await expect(point('Noé', 'Démonstration')).toHaveValue('3');
		await point('Alix', 'Choix techniques').fill('4');
		await point('Alix', longCriterion).fill('7');
		await point('Noé', 'Choix techniques').fill('4');
		await page.getByLabel('Statut · Alix', { exact: true }).selectOption('graded');
		await page.getByText('Observation privée · Alix', { exact: true }).click();
		await page.getByLabel('Observation privée pour Alix', { exact: true }).fill('Présentation claire.');
		const attempts: OralGradeCommand[] = [];
		await page.route(
			(url) => url.search === '?/savePassage',
			async (route) => {
				attempts.push(await readFormActionCommand<OralGradeCommand>(route.request()));
				if (attempts.length === 1) {
					const saved = await route.fetch();
					expect(saved.ok()).toBe(true);
					await route.abort('failed');
				} else await route.continue();
			}
		);
		await page.getByRole('button', { name: 'Valider 1 note et enregistrer le passage', exact: true }).click();
		await page.getByRole('button', { name: 'Réessayer l’enregistrement' }).click();
		await expect(page.getByRole('heading', { name: 'Choisir un passage' })).toBeFocused();
		expect(attempts).toHaveLength(2);
		expect(attempts[1]).toEqual(attempts[0]);
		const saved = await getOralWorkspace(db, f.contextId, f.oral.id, [f.members[0].id]);
		expect(saved.participants[0]).toMatchObject({ revision: 1, observation: 'Présentation claire.', status: 'graded' });
		await choose(['Noé']);
		await expect(point('Noé', 'Choix techniques')).toHaveValue('4');
		await expect(point('Noé', longCriterion)).toHaveValue('');
		await expect(page.getByLabel('Statut · Noé', { exact: true })).toHaveValue('to_evaluate');
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	} finally {
		client.close();
	}
});

test('switches students and saves a decision in an oral group without criteria', async ({ app, page }, info) => {
	page.setDefaultTimeout(15000);
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		const db = createDatabase(client);
		const f = await seedOralDefense(db);
		await db.update(rubricLines).set({ retiredAt: new Date() }).where(eq(rubricLines.assessmentId, f.oral.id));
		const [first, second] = f.members;
		const query = new URLSearchParams([
			['etudiant', first.id],
			['etudiant', second.id]
		]);
		await activate(page, app);
		await page.goto(`${app.origin}/enseignant/notation/${f.contextId}/soutenance/${f.oral.id}?${query}`);
		await expect(page.getByText('Aucun critère pour cette soutenance', { exact: true })).toBeVisible();
		const individual = page.getByRole('button', { name: 'Fiche par étudiant', exact: true });
		if (info.project.name === 'desktop') {
			await expect(page.getByRole('button', { name: 'Grille du groupe', exact: true })).toHaveAttribute(
				'aria-pressed',
				'true'
			);
			await individual.click();
		}
		await expect(individual).toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByLabel('Statut · Alix', { exact: true })).toBeVisible();
		const student = page.getByRole('combobox', { name: 'Fiche de', exact: true });
		await expect(student).toBeVisible();
		const status = page.getByLabel('Statut · Noé', { exact: true });
		await expect(async () => {
			await student.selectOption(second.id);
			await expect(status).toBeVisible({ timeout: 1000 });
		}).toPass({ timeout: 15000 });
		await status.selectOption('absent_justified');
		await page.getByText('Observation privée', { exact: true }).click();
		const observation = page.getByLabel('Observation privée pour Noé', { exact: true });
		await observation.fill('Rattrapage prévu.');
		await page.getByRole('button', { name: 'Enregistrer le passage', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Choisir un passage' })).toBeFocused();
		const saved = await getOralWorkspace(db, f.contextId, f.oral.id, [first.id, second.id]);
		expect(saved.participants).toMatchObject([
			{ id: first.id, status: 'to_evaluate', observation: '', revision: 0 },
			{ id: second.id, status: 'absent_justified', observation: 'Rattrapage prévu.', revision: 1 }
		]);
	} finally {
		client.close();
	}
});

test('opens a postponed planned passage, keeps a manual timer and reopens the same student from the roster', async ({
	app,
	page
}) => {
	page.setDefaultTimeout(15000);
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		const db = createDatabase(client);
		const f = await seedOralDefense(db);
		await activate(page, app);
		await page.goto(app.origin + '/enseignant/notation/' + f.contextId + '/soutenance/' + f.oral.id);
		const trigger = page.getByRole('button', { name: /^Planning indicatif/ });
		await expect(trigger).toBeEnabled();
		await page.evaluate(() => document.fonts.ready);
		await trigger.scrollIntoViewIfNeeded();
		const chooserLayout = page.locator('.chooser');
		const before = await chooserLayout.boundingBox();
		await trigger.click();
		const planning = page.getByRole('dialog', { name: 'Planning indicatif', exact: true });
		await expect(planning).toBeVisible();
		expect(await chooserLayout.boundingBox()).toEqual(before);
		await planning.getByRole('button', { name: 'Ajouter une date' }).click();
		const startsAt = planning.getByLabel('Début de la séance');
		await startsAt.fill('2026-12-04T09:00');
		await page.keyboard.press('Escape');
		await expect(planning).toBeHidden();
		await expect(trigger).toBeFocused();
		await trigger.click();
		await expect(startsAt).toHaveValue('2026-12-04T09:00');
		await planning.getByRole('button', { name: 'Annuler', exact: true }).click();
		const confirmation = page.getByRole('alertdialog', { name: 'Abandonner les modifications du planning ?' });
		await confirmation.getByRole('button', { name: 'Revenir au planning' }).click();
		await expect(confirmation).toBeHidden();
		await expect(startsAt).toHaveValue('2026-12-04T09:00');
		await planning.getByRole('button', { name: 'Ajouter un passage' }).click();
		await planning.getByRole('checkbox', { name: 'Lou', exact: true }).check();
		await planning.getByLabel('Durée (minutes)').fill('1');
		await planning.getByRole('button', { name: 'Reporter sans date' }).click();
		await planning.getByRole('button', { name: 'Ajouter une pause' }).click();
		await submitWithDelayedReceipt(page, planning, '?/saveSchedule', 'Enregistrer le planning');
		await expect(planning.getByText('Planning enregistré.')).toBeVisible();
		await expect(planning.getByText(/Reporté · à reprogrammer/)).toBeVisible();
		const selected = await getOralWorkspace(db, f.contextId, f.oral.id, [f.members[2].id]);
		expect(selected.participants[0]).toMatchObject({ revision: 0, status: 'to_evaluate' });
		expect(selected.schedule.sessions[0].startsAt).toBe('2026-12-04T08:00:00.000Z');
		await planning.getByRole('button', { name: 'Ouvrir le passage' }).click();
		const timer = page.getByRole('timer', { name: 'Temps du passage' });
		await expect(timer).toContainText('Temps restant 01:00');
		const now = Date.now();
		await page.clock.install({ time: new Date(now) });
		await page.clock.pauseAt(new Date(now + 1000));
		await page.getByRole('button', { name: 'Démarrer' }).click();
		await page.clock.fastForward(61000);
		await expect(timer).toContainText('Dépassement 00:01');
		await page.getByRole('button', { name: 'Mettre en pause' }).click();
		const paused = await timer.textContent();
		await page.clock.fastForward(5000);
		expect(await timer.textContent()).toBe(paused);
		await page.getByRole('button', { name: 'Reprendre', exact: true }).click();
		await page.clock.fastForward(2000);
		await expect(timer).toContainText('Dépassement 00:03');
		await page.clock.resume();
		await page.getByRole('textbox', { name: 'Lou · Démonstration' }).fill('0');
		await page.getByRole('button', { name: 'Enregistrer pour y revenir', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Choisir un passage' })).toBeFocused();
		const chooser = page.getByRole('region', { name: 'Choisir un passage' });
		await chooser.getByRole('checkbox', { name: 'Lou', exact: true }).check();
		await chooser.getByRole('button', { name: 'Ouvrir le passage' }).click();
		await expect(timer).toHaveText(/Temps écoulé\s*00:00\s*$/);
		await expect(page.getByRole('button', { name: 'Démarrer' })).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'Lou · Démonstration' })).toHaveValue('0');
	} finally {
		client.close();
	}
});
