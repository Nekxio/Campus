import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { pathToFileURL } from 'node:url';
import { createDatabase } from '../../src/lib/server/db/index.js';
import * as tables from '../../src/lib/server/db/schema.js';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';
import { fulfillFormAction, readFormActionCommand } from './support/form-actions.js';
import type { CalendarCommand } from '../../src/lib/domain/calendar-subscription.js';
import type { CalendarSettings } from '../../src/lib/domain/calendar-subscription.js';

test('calendar connection previews explicit mappings, preserves choices on failure and disconnects safely @mobile', async ({
	page,
	app
}) => {
	await activate(page, app);
	await page.clock.setFixedTime(new Date('2026-11-12T12:00:00Z'));
	const contextId = '11111111-1111-4111-8111-111111111111';
	const lessonId = '22222222-2222-4222-8222-222222222222';
	const startsAt = '2026-11-18T08:00:00.000Z';
	const endsAt = '2026-11-18T10:00:00.000Z';
	const past = { startsAt: '2026-11-04T08:00:00.000Z', endsAt: '2026-11-04T10:00:00.000Z' };
	const course = 'Web et intégration — groupe de démonstration';
	const state: CalendarSettings = {
		connection: {
			active: false,
			revision: 1,
			lastSuccess: null,
			lastAttempt: null,
			error: '',
			previewAt: '2026-11-12T11:59:00.000Z',
			mappings: [],
			events: [
				{
					key: 'event-1',
					course,
					title: 'Cours Web',
					startsAt,
					endsAt,
					cancelled: false
				},
				{ key: 'past', course, title: 'Cours passé', ...past, cancelled: false },
				{ key: 'cancelled', course, title: 'Cours annulé', startsAt, endsAt, cancelled: true }
			]
		},
		contexts: [
			{
				id: contextId,
				label: 'Initiation au web · B2 Démo',
				academicYear: '2026-2027',
				lessons: [
					{ id: lessonId, title: 'Séance préparée', startsAt, endsAt },
					{ id: '55555555-5555-4555-8555-555555555555', title: 'Séance passée', ...past }
				]
			},
			{
				id: '33333333-3333-4333-8333-333333333333',
				label: 'Initiation au web · B2 Démo · 2025-2026',
				academicYear: '2025-2026',
				lessons: []
			},
			{
				id: '44444444-4444-4444-8444-444444444444',
				label: 'Initiation au web · B2 Démo · 2027-2028',
				academicYear: '2027-2028',
				lessons: []
			}
		],
		issues: []
	};
	let failConnection = true;
	let previewRequests = 0;
	let connectionRequests = 0;
	let releaseConnection!: () => void;
	const connectionResponse = new Promise<void>((resolve) => {
		releaseConnection = resolve;
	});
	await page.route('**/enseignant/applications?/calendarCommand', async (route) => {
		const command = await readFormActionCommand<CalendarCommand>(route.request());
		if (command.action === 'sync') {
			state.connection!.error = 'Actualisation impossible. Les dernières séances sont conservées.';
			return fulfillFormAction(route, { receipt: state });
		}
		if (command.action === 'preview') {
			if (command.url.startsWith('http:'))
				return fulfillFormAction(route, {
					status: 422,
					message: 'Renseignez le lien HTTPS privé fourni par Pronote Campus.'
				});
			previewRequests++;
			if (previewRequests === 1)
				return fulfillFormAction(route, {
					status: 422,
					message:
						'Pronote Campus a refusé le téléchargement (HTTP 403). Recopiez le lien d’abonnement complet depuis l’école. Aucune séance n’a été modifiée.'
				});
			return fulfillFormAction(route, { receipt: state });
		}
		if (command.action === 'connect') {
			connectionRequests++;
			expect(command.mappings).toEqual([
				{
					course: state.connection!.events[0].course,
					contextId,
					adoptions: [{ key: 'event-1', lessonId }]
				}
			]);
			if (failConnection)
				return fulfillFormAction(route, {
					status: 409,
					message: 'Le planning a changé. Vérifiez vos choix.'
				});
			await connectionResponse;
			state.connection!.active = true;
			state.connection!.revision = 2;
			state.connection!.mappings = [{ course: state.connection!.events[0].course, contextId }];
			return fulfillFormAction(route, { receipt: state });
		}
		state.connection!.active = false;
		state.connection!.revision = 3;
		return fulfillFormAction(route, { receipt: state });
	});
	await page.goto(app.origin + '/enseignant/applications');
	await expect(page.locator('#calendar-form')).toHaveAttribute('data-enhanced', 'true');
	const urlField = page.getByLabel('Lien d’abonnement iCalendar');
	await urlField.fill('http://example.test/demo.ics');
	await page.getByRole('button', { name: 'Examiner le calendrier' }).click();
	await expect(urlField).toHaveAttribute('aria-invalid', 'true');
	await expect(urlField).toHaveValue('http://example.test/demo.ics');
	await expect(urlField).toHaveAccessibleDescription(/Renseignez le lien HTTPS privé fourni par Pronote Campus/);
	await expect(urlField).toBeFocused();
	await urlField.fill('https://school.pronote-campus.net/hp/Telechargements/ical/demo.ics?icalsecurise=fictional');
	await page.getByRole('button', { name: 'Examiner le calendrier' }).click();
	await expect(urlField).toHaveAttribute('aria-invalid', 'true');
	await expect(urlField).toHaveAccessibleDescription(/Pronote Campus a refusé le téléchargement \(HTTP 403\)/);
	await expect(urlField).toBeFocused();
	await expect(urlField).toHaveValue(
		'https://school.pronote-campus.net/hp/Telechargements/ical/demo.ics?icalsecurise=fictional'
	);
	await page.getByRole('button', { name: 'Examiner le calendrier' }).click();
	await expect.poll(() => previewRequests).toBe(2);
	await expect(urlField).not.toHaveAttribute('aria-invalid', 'true');
	const mapping = page.getByLabel('Module Campus pour Web et intégration — groupe de démonstration');
	await expect(mapping).toHaveValue('');
	await expect(mapping.locator('option')).toHaveText(['Ne pas importer ce cours', 'Initiation au web · B2 Démo']);
	const connect = page.getByRole('button', { name: 'Connecter les cours sélectionnés', exact: true });
	await expect(page.getByRole('heading', { name: 'Associer les cours' })).toBeFocused();
	await connect.click();
	await expect(mapping).toBeFocused();
	await expect(mapping).toHaveAttribute('aria-invalid', 'true');
	await expect(mapping).toHaveAccessibleDescription('Choisissez au moins un cours à importer.');
	await expect(page.getByRole('alert')).toHaveCount(1);
	await mapping.selectOption(contextId);
	await expect(page.getByText('1 séance à venir', { exact: true })).toBeVisible();
	await expect(page.getByLabel(/Séance existante pour Cours (passé|annulé)/)).toHaveCount(0);
	const adoption = page.getByLabel('Séance existante pour Cours Web');
	await expect(adoption).toHaveValue('');
	await connect.click();
	await expect(adoption).toBeFocused();
	await expect(adoption).toHaveAttribute('aria-invalid', 'true');
	await expect(adoption).toHaveAttribute('aria-required', 'true');
	await adoption.selectOption(lessonId);
	const reviewedUrl = await urlField.inputValue();
	await urlField.fill('https://example.test/other.ics');
	await expect(connect).toBeDisabled();
	await expect(page.getByText('Examinez le nouveau lien pour mettre à jour cet aperçu.')).toBeVisible();
	await urlField.fill(reviewedUrl);
	await expect(adoption).toHaveValue(lessonId);
	await connect.click();
	await expect(page.getByRole('alert')).toContainText('Le planning a changé. Vérifiez vos choix.');
	await expect(mapping).toHaveValue(contextId);
	await expect(adoption).toHaveValue(lessonId);
	failConnection = false;
	try {
		await connect.click();
		await expect(page.getByRole('button', { name: 'Connexion en cours…', exact: true })).toBeDisabled();
		await expect(page.getByRole('button', { name: 'Examiner le calendrier', exact: true })).toBeDisabled();
		await expect.poll(() => connectionRequests).toBe(2);
	} finally {
		releaseConnection();
	}
	await expect(page.getByText('Synchronisation active', { exact: true })).toBeVisible();
	await expect(page.getByLabel('Lien d’abonnement iCalendar')).toHaveCount(0);
	await expect(page.getByText('icalsecurise=fictional')).toHaveCount(0);
	const refresh = page.getByRole('button', { name: 'Actualiser maintenant' });
	await refresh.click();
	await expect(refresh).toHaveAccessibleDescription(/Actualisation impossible/);
	await expect(refresh).toBeFocused();
	await page.getByRole('button', { name: 'Déconnecter le calendrier', exact: true }).click();
	await expect(page.getByText('Les séances et leur préparation resteront dans Campus.', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Garder la connexion' })).toBeFocused();
	await page.getByRole('button', { name: 'Garder la connexion' }).click();
	const disconnect = page.getByRole('button', { name: 'Déconnecter le calendrier', exact: true });
	await expect(disconnect).toBeFocused();
	await disconnect.click();
	const confirm = page.getByRole('button', { name: 'Confirmer la déconnexion' });
	await expect(confirm).toBeInViewport({ ratio: 1 });
	await expect(confirm).toHaveAccessibleDescription('Les séances et leur préparation resteront dans Campus.');
	await confirm.click();
	await expect(page.getByText('Synchronisation arrêtée', { exact: true })).toBeVisible();
	await expect(urlField).toHaveValue('');
	await expect(urlField).not.toHaveAttribute('aria-invalid', 'true');
	await expect(page.locator('#calendar-form')).not.toContainText('Renseignez le lien');
});

test('imported lesson planning protects school times and preserves saved notes during module edits', async ({
	page,
	app
}, info) => {
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	const db = createDatabase(client);
	const moduleId = crypto.randomUUID();
	const contextId = crypto.randomUUID();
	const lessonId = crypto.randomUUID();
	const mappingId = crypto.randomUUID();
	const generation = crypto.randomUUID();
	const title = 'Intégration web et accessibilité — séance de démonstration avec un intitulé particulièrement long';
	const startsAt = new Date('2026-11-04T08:00:00.000Z');
	const endsAt = new Date('2026-11-04T10:00:00.000Z');
	try {
		const [teacher] = await db
			.select({ id: tables.user.id })
			.from(tables.user)
			.where(eq(tables.user.email, 'teacher-browser@example.test'));
		const [annualClass] = await db.select().from(tables.classes).where(eq(tables.classes.id, app.ids.currentClass));
		await db.insert(tables.modules).values({ id: moduleId, title: 'Test calendrier — Préparation conservée' });
		await db.insert(tables.teachingContexts).values({
			id: contextId,
			moduleId,
			classId: annualClass.id,
			className: annualClass.name,
			academicYear: annualClass.academicYear
		});
		await db.insert(tables.calendarSubscriptions).values({
			teacherId: teacher.id,
			generation,
			url: 'https://school.pronote-campus.net/hp/Telechargements/ical/fictional.ics',
			active: false
		});
		await db.insert(tables.calendarMappings).values({
			id: mappingId,
			teacherId: teacher.id,
			generation,
			course: 'Intégration web',
			contextId,
			active: false
		});
		await db.insert(tables.lessons).values({
			id: lessonId,
			contextId,
			title,
			startsAt,
			endsAt,
			recap: 'Préparation initiale conservée',
			toDo: 'Consignes initiales conservées'
		});
		await db
			.insert(tables.calendarLessons)
			.values({ lessonId, mappingId, eventKey: 'fictional-occurrence', status: 'disconnected' });
		await activate(page, app);
		await page.goto(`${app.origin}/enseignant/modules/${moduleId}?section=planning&contexte=${contextId}`);
		await readyModuleEditor(page);
		const section = page.getByLabel(/^Section du (module|cours)$/);
		if (await section.isVisible()) await section.selectOption('planning');
		else await page.getByRole('tab', { name: 'Classe et planning', exact: false }).click();
		const lessonTitle = page.getByLabel('Intitulé de la séance', { exact: true });
		const starts = page.getByLabel('Début', { exact: true });
		const ends = page.getByLabel('Fin', { exact: true });
		const retiredFields = page.getByLabel(/^(Récapitulatif|À faire)/);
		await expect(lessonTitle).toHaveValue(title);
		for (const input of [lessonTitle, starts, ends]) await expect(input).toHaveJSProperty('readOnly', true);
		await expect(page.getByRole('button', { name: `Retirer ${title}`, exact: true })).toHaveCount(0);
		await expect(page.getByText('Synchronisation déconnectée', { exact: true })).toBeVisible();
		await expect(retiredFields).toHaveCount(0);
		for (const width of [1728, 375]) {
			await page.setViewportSize({ width, height: 851 });
			for (const colorScheme of ['light', 'dark'] as const) {
				await page.emulateMedia({ colorScheme });
				expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
				await lessonTitle.focus();
				await expect(lessonTitle).toBeFocused();
				await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
				await page.screenshot({
					animations: 'disabled',
					path: info.outputPath(`calendar-planning-${width}-${colorScheme}.png`),
					fullPage: true
				});
			}
		}
		await page.goto(`${app.origin}/enseignant/modules/${moduleId}?contexte=${contextId}`);
		await readyModuleEditor(page);
		const moduleTitle = 'Test calendrier — Module renommé';
		await page.getByLabel(/^Nom du (module|cours)$/).fill(moduleTitle);
		const save = page.getByRole('button', { name: /^Enregistrer le (module|cours)$/ }).first();
		await save.click();
		await expect
			.poll(async () => (await db.select().from(tables.modules).where(eq(tables.modules.id, moduleId)))[0]?.title)
			.toBe(moduleTitle);
		const [saved] = await db.select().from(tables.lessons).where(eq(tables.lessons.id, lessonId));
		expect(saved).toMatchObject({
			title,
			startsAt,
			endsAt,
			recap: 'Préparation initiale conservée',
			toDo: 'Consignes initiales conservées'
		});
		await page.goto(`${app.origin}/enseignant/modules/${moduleId}?section=planning&contexte=${contextId}`);
		await readyModuleEditor(page);
		if (await section.isVisible()) await section.selectOption('planning');
		else await page.getByRole('tab', { name: 'Classe et planning', exact: false }).click();
		await expect(retiredFields).toHaveCount(0);
		await expect(lessonTitle).toHaveValue(title);
		await expect(lessonTitle).toHaveJSProperty('readOnly', true);
		const publicPage = await page.context().newPage();
		const publicCalendarRequests: string[] = [];
		publicPage.on('request', (request) => {
			if (new URL(request.url()).pathname === '/api/teaching/calendar') publicCalendarRequests.push(request.method());
		});
		try {
			await publicPage.goto(`${app.origin}/modules/${app.ids.publicationContext}`);
			await expect(
				publicPage.getByRole('heading', { name: 'Application web · publication démo', exact: true })
			).toBeVisible();
			await publicPage.goto(`${app.origin}/modules/${app.ids.publicationContext}?tab=dossiers`);
			const dossiers = publicPage.getByRole('heading', { name: 'Dossiers et remises', exact: true });
			await expect(dossiers).toBeVisible();
			await publicPage.reload();
			await expect(dossiers).toBeVisible();
			expect(publicCalendarRequests).toEqual([]);
		} finally {
			await publicPage.close();
		}
	} finally {
		client.close();
	}
});
