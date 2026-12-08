import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { moduleDetailSchema } from '../../src/lib/domain/teaching.js';
import { editableModule } from '../../src/lib/teaching/types.js';
import type { BrowserFixture } from './support/process.js';
import {
	publicationReviewDataSchema,
	publicationSnapshotSchema,
	type PublicationSnapshot
} from '../../src/lib/domain/publication.js';

const publicId = 'c8a5f1a8-b4f1-431f-b048-2f581caf34a7';
const s1 = 'b9853eeb-a3a4-49e4-8c60-b15f81bc42be';
const s2 = '6a102ebd-eb91-4555-88ef-3eee15690252';
const hiddenResourceId = 'ed07ddd1-dd13-48de-ab73-3c1f8e23cc67';
const morning = '1ad0c273-bbe0-4f0a-8511-9983928585a6';
const afternoon = 'd2e68628-166c-41ff-83fb-d6b523b0fc7a';
const planning = '9f0ac563-7671-4d43-8049-18f237fc0975';
const sourceMapping = randomUUID();
const followUp = '853cf5a6-355d-4724-a0f3-8cccd80418e5';
const pixelWorkshops = [
	['472d0f61-fb02-4d67-b9a2-9269666bf126', 'Pixel & Manette · Cadrer la commande'],
	['4958b30b-a73e-4196-8228-cc16b09c9560', 'Pixel & Manette · Construire le plan initial'],
	[followUp, 'Pixel & Manette · Suivre le projet et préparer une décision']
] as const;
const firstDeadline = '23 janvier 2027, 23 h 59';
const secondDeadline = '1er mai 2027, 23 h 59';
const firstFile = 'BTS-SIO1_S1_NOM_Prenom.pdf';
const secondFile = 'BTS-SIO1_S2_NOM_Prenom.pdf';
const singleFile = 'Dossier_Nom.pdf';
const submission =
	'- Déposer un seul PDF dans le devoir créé à cet effet sur Teams.\n- Appliquer les consignes de mise en page.\n- Vérifier les liens.';
const oldAssessment = randomUUID();
const oldLesson = randomUUID();
const morningWorkshop = randomUUID();
const afternoonWorkshop = randomUUID();
const filterWorkshop = randomUUID();

const exercise = (id: string, title: string, instructions = 'Lire le document.', semester: 'S1' | 'S2' = 'S2') => ({
	id,
	title,
	instructions,
	solution: '',
	code: '',
	semester
});
const project = (assessmentId: string, title: string, distribution: number[][]) => ({
	assessmentId,
	title,
	kind: 'project' as const,
	groups: distribution.map((points, group) => ({
		title: `Famille ${group + 1}`,
		lines: points.map((maxPoints, index) => ({
			label: group === 0 && index === 0 ? 'Vérification' : `Critère ${group + 1}.${index + 1}`,
			description: 'Attendu au maximum.\n\nMaîtrise partielle.',
			maxPoints
		}))
	}))
});
const baseSnapshot = (): PublicationSnapshot => ({
	version: 2,
	title: 'Cours de vérification',
	description: 'Introduction du module.\n\nSemestre 1 · Préparer des preuves.\n\nSemestre 2 · Monter un dossier.',
	className: 'Classe fictive',
	academicYear: '2026-2027',
	resources: [],
	deadlines: [],
	recap: '',
	toDo: '',
	objectives: [],
	studentContent: { instructions: '', projectInstructions: '', exercises: [] },
	rubric: [],
	lessonNotes: []
});
const completeSnapshot = (): PublicationSnapshot => ({
	...baseSnapshot(),
	resources: [{ id: hiddenResourceId, label: 'Diaporama de test', url: 'https://example.test/test', kind: 'course' }],
	rubric: [
		project(s1, 'Dossier S1', [[4, 4, 4, 4], [4], [4, 4, 4, 4, 4]]),
		project(s2, 'Dossier S2', [
			[3, 3, 2],
			[4, 2],
			[4, 3, 3],
			[3, 3],
			[2, 2, 2, 2, 2]
		])
	],
	deadlines: [
		{ assessmentId: s1, label: 'Dossier S1', dueAt: '2027-01-23T22:59:59.999Z', submissionInstructions: submission },
		{ assessmentId: s2, label: 'Dossier S2', dueAt: '2027-05-01T21:59:00Z', submissionInstructions: submission }
	],
	studentContent: {
		instructions: [
			'## Consignes des livrables',
			'### Remise sur Teams',
			`- **S1** · \`${firstFile}\` · 4 à 6 pages.\n- **S2** · \`${secondFile}\` · 6 à 8 pages.`,
			'### Mise en page',
			'- Arial 12 pt.\n- Marges de 2,5 cm.',
			'### Évaluation',
			'Dossier 85 %, quiz 15 %. Le quiz 1 remplace le résultat précédent.',
			'## Pixel & Manette · Commande du premier site de vente',
			'### Annexe 3 · Relevés {#pixel-manette-releves}',
			'| Mesure | Colonne 2 | Colonne 3 | Colonne 4 |\n|---|---|---|---|\n| Volume | 2 | 3 | 4 |'
		].join('\n\n'),
		projectInstructions: '',
		dossiers: [
			{ assessmentId: s1, instructions: '## Preuves à réunir\n\nPortfolio obligatoire hors barème.', resourceIds: [] },
			{
				assessmentId: s2,
				instructions: [
					'## Demande de l’association Passerelle',
					'Ouvrir un portail.',
					'## Les cinq pièces à remettre',
					[
						'| Nº | Pièce | Détail |',
						'|---|---|---|',
						...['Cahier des charges', 'Méthode', 'Planification', 'Matrice des risques', 'Tableau de bord'].map(
							(label, index) => `| ${index + 1} | ${label} | Décrire la pièce ${index + 1}. |`
						)
					].join('\n'),
					'## Barème du dossier S2',
					'Vérifications individuelles.',
					'| Critère | Points | Attendu au maximum |\n|---|---|---|\n| Vérification | 3 | Un point par critère d’acceptation vérifiable. |',
					'## Relevés du cas Passerelle',
					'### Disponibilités',
					'| Semaine | Capacité |\n|---|---|\n| S1 | 12 h |',
					'### Relevés de suivi',
					'| Date | Charge | Reste | Activités |\n|---|---|---|---|\n| 14 mars | 54 h | 68 h | 3 |',
					'Une demande de filtre est à arbitrer.'
				].join('\n\n'),
				resourceIds: []
			}
		],
		exercises: [
			...pixelWorkshops.map(([id, title]) => exercise(id, title)),
			exercise(morningWorkshop, 'Organisation du matin', 'Consulter son plan.', 'S1'),
			exercise(afternoonWorkshop, 'Veille de l’après-midi', 'Trier les sources.', 'S1'),
			exercise(filterWorkshop, 'Passerelle · Arbitrer une demande de filtre', '## Filtre {#passerelle-filtre}'),
			...Array.from({ length: 4 }, (_, index) => exercise(randomUUID(), `Pixel · Document ${index + 1}`))
		]
	},
	lessonNotes: [
		{
			id: oldLesson,
			label: 'Séance du 18 novembre',
			startsAt: '2026-11-18T08:00:00Z',
			recap: '9 h à 12 h 30. Consulter [la trame](https://example.test/trame).',
			toDo: 'Vérifier le plan.'
		},
		{
			id: morning,
			label: 'Organisation personnelle',
			startsAt: '2026-12-03T08:00:00Z',
			recap: '9 h à 12 h 30. Planifier.',
			toDo: 'Reprendre ses notes.',
			exerciseIds: [morningWorkshop]
		},
		{
			id: afternoon,
			label: 'Organiser sa première veille',
			startsAt: '2026-12-03T12:30:00Z',
			recap: '13 h 30 à 17 h. Lire les flux.\n\nhttps://example.test/rss\nhttps://example.test/actualites',
			toDo: 'Comparer les flux.',
			exerciseIds: [afternoonWorkshop]
		},
		{
			id: planning,
			label: 'Construire et tester le plan initial',
			startsAt: '2027-03-04T12:30:00Z',
			recap: 'Planifier les versions.',
			toDo: 'Annoter le plan de l’atelier.\n\nCommencer le plan du dossier.',
			exerciseIds: [pixelWorkshops[1][0]]
		},
		{
			id: sourceMapping,
			label: 'Recouper et cartographier les sources',
			startsAt: '2027-03-31T11:30:00Z',
			recap: 'Vérifier l’origine des informations.',
			toDo: '- Cette semaine, noter les sources.\n- La semaine suivante, comparer les synthèses.'
		}
	]
});
const publishFixture = async (app: BrowserFixture, snapshot: PublicationSnapshot, publicContext = publicId) => {
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		await client.batch(
			[
				{
					sql: 'UPDATE module_publication SET snapshot = ? WHERE context_id = ?',
					args: [JSON.stringify(publicationSnapshotSchema.parse(snapshot)), app.ids.publicationContext]
				},
				{
					sql: 'UPDATE public_module_link SET id = ? WHERE context_id = ?',
					args: [publicContext, app.ids.publicationContext]
				},
				...(publicContext === publicId
					? (await readFile('drizzle/0020_course_reader_metadata.sql', 'utf8'))
							.split('--> statement-breakpoint')
							.slice(2)
					: [])
			],
			'write'
		);
	} finally {
		client.close();
	}
	return `${app.origin}/modules/${publicContext}`;
};
const chooseTab = async (page: Page, name: string) => {
	if (page.viewportSize()!.width >= 1024) {
		const tab = page.getByRole('tab', { name, exact: true });
		await expect(async () => {
			await tab.click();
			await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1000 });
		}).toPass();
	} else {
		const dialog = page.getByRole('dialog', { name: 'Contenu du cours' });
		const trigger = page.getByRole('button', { name: /^Changer de rubrique/ });
		await expect(async () => {
			if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
			await expect(dialog).toBeVisible({ timeout: 1000 });
		}).toPass();
		await dialog.getByRole('button', { name, exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(trigger).toHaveText(name);
	}
};

test('a single semester keeps its workshop filters and shows the individual quiz maxima', async ({
	app,
	page
}, info) => {
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 375, height: 812 });
	const snapshot = completeSnapshot();
	const maxima = [10, 9, 8];
	const url = await publishFixture(app, {
		...snapshot,
		description: 'Semestre 1 · Préparer des preuves.',
		deadlines: snapshot.deadlines.filter((deadline) => deadline.assessmentId === s1),
		rubric: [
			snapshot.rubric[0],
			{
				assessmentId: randomUUID(),
				title: 'S1 · Quiz notés',
				kind: 'quiz',
				groups: [
					{
						title: 'Points par quiz',
						lines: maxima.map((maxPoints, index) => ({
							label: `Quiz ${index + 1}`,
							description: '',
							maxPoints
						}))
					}
				]
			}
		],
		studentContent: {
			instructions: '',
			projectInstructions: '',
			dossierGuidance: {
				gradingRules: 'Chaque score est ramené sur 20, puis les trois notes ont le même poids.',
				pdfLayout: ''
			},
			dossiers: [
				{
					...snapshot.studentContent.dossiers![0],
					semester: 'S1',
					subject: `Prépare ton dossier.\n\n- [Préparer mon repère de classement](?tab=supports&atelier=${morningWorkshop})\n- [Préparer ma veille](?tab=supports&atelier=${afternoonWorkshop})`
				}
			],
			exercises: [
				...snapshot.studentContent.exercises.filter((workshop) => workshop.semester === 'S1'),
				...Array.from({ length: 4 }, (_, index) => exercise(randomUUID(), `Atelier ${index + 1}`, '', 'S1'))
			]
		},
		lessonNotes: snapshot.lessonNotes.filter(({ id }) => id === morning || id === afternoon)
	});

	await page.goto(`${url}?tab=supports&scope=S1`);
	const search = page.getByRole('searchbox', { name: 'Rechercher un support' });
	const scope = page.getByLabel('Afficher', { exact: true });
	const workshops = page.getByRole('list', { name: 'Ateliers disponibles' });
	await expect(scope.getByRole('option', { name: 'Semestre 1' })).toHaveCount(0);
	await expect(scope).toHaveValue('all');
	await expect(workshops.getByRole('link')).toHaveCount(6);
	await expect(async () => {
		await search.fill('veille');
		await expect(workshops.getByRole('link')).toHaveCount(1, { timeout: 1000 });
	}).toPass();
	await workshops.getByRole('link', { name: 'Veille de l’après-midi' }).click();
	await page.getByRole('link', { name: 'Retour aux supports' }).click();
	await expect(search).toHaveValue('veille');
	await search.clear();
	await expect(page).not.toHaveURL(/[?&]q=/);
	await expect(workshops.getByRole('link')).toHaveCount(6);
	await scope.selectOption(`lesson:${morning}`);
	await expect(workshops.getByRole('link')).toHaveCount(1);
	await expect(workshops.getByRole('link', { name: 'Organisation du matin' })).toBeVisible();

	await page.goto(`${url}?tab=dossiers&dossier=${s1}`);
	const subject = page.getByRole('heading', { name: 'Sujet', exact: true }).locator('..');
	for (const [label, id] of [
		['Préparer mon repère de classement', morningWorkshop],
		['Préparer ma veille', afternoonWorkshop]
	]) {
		const link = subject.getByRole('link', { name: label, exact: true });
		await expect(link).toHaveAttribute('href', new RegExp(`atelier=${id}`));
	}
	const rules = page.getByText('Règles de notation et de retard', { exact: true });
	await rules.click();
	await expect(page.getByText('Chaque score est ramené sur 20, puis les trois notes ont le même poids.')).toBeVisible();
	const quiz = page.getByRole('heading', { name: 'Barèmes des quiz', exact: true });
	await expect(quiz).toBeVisible();
	await expect(page.getByText('Max. 27 points', { exact: true })).toHaveCount(0);
	await quiz.click();
	for (const [index, maxPoints] of maxima.entries()) {
		const quizLabel = page.getByText(`Quiz ${index + 1}`, { exact: true });
		await expect(quizLabel.locator('..')).toContainText(`Max. ${maxPoints} points`);
	}

	await page.goto(`${url}?tab=dossiers&dossier=${s2}`);
	const dossiers = page.getByRole('region', { name: 'Dossiers et remises' });
	await expect(dossiers.getByRole('link', { name: 'Ouvrir le dossier S1' })).toBeVisible();
	await page.goto(`${url}?tab=supports&doc=${randomUUID()}&scope=S2&q=Pixel#festival-plan`);
	await expect(workshops.getByRole('link')).toHaveCount(6);
	await expect(search).toHaveValue('');
	await expect(async () => {
		await search.fill('veille');
		await expect(workshops.getByRole('link')).toHaveCount(1, { timeout: 1000 });
	}).toPass();
	await expect(page).not.toHaveURL(/doc=/);
});

test('dossier introduction links coexist with the subject reference in preview and publication', async ({
	app,
	page
}) => {
	await activate(page, app);
	const { publicationModule: moduleId, publicationContext: contextId } = app.ids;
	const endpoint = `${app.origin}/api/teaching/modules/${moduleId}`;
	const reviewEndpoint = `${endpoint}/publication?contexte=${contextId}`;
	const currentReview = publicationReviewDataSchema.parse(await (await page.request.get(reviewEndpoint)).json());
	const selection = currentReview.selected;
	const assessmentId = selection?.draft?.rubric.find(({ kind }) => kind === 'project')?.assessmentId;
	if (!selection || !assessmentId) throw new Error('The publication fixture must contain a project assessment.');
	const saved = moduleDetailSchema.parse(await (await page.request.get(endpoint)).json());
	const draft = editableModule(saved);
	const documentId = randomUUID();
	const subjectLabel = 'Ouvrir le cas du festival';
	const introLabel = 'Lire les relevés du festival';
	draft.studentContent = {
		...draft.studentContent!,
		dossiers: [
			{
				assessmentId,
				instructions: '',
				resourceIds: [],
				subject: 'Étudier le festival.',
				subjectReference: { label: subjectLabel, documentId, sectionId: 'festival-brief' }
			}
		],
		referenceDocuments: [
			{
				id: documentId,
				title: 'Cas du festival',
				semester: 'S2',
				status: 'published',
				sections: [
					{ id: 'festival-brief', markdown: '## Demande du festival' },
					{ id: 'festival-releves', markdown: '## Relevés du festival' }
				]
			}
		]
	};
	draft.reader = {
		dossiers: {
			[assessmentId]: {
				introLinks: [
					{ label: subjectLabel, target: { tab: 'supports', document: documentId, anchor: 'festival-brief' } },
					{ label: introLabel, target: { tab: 'supports', document: documentId, anchor: 'festival-releves' } }
				]
			}
		}
	};
	const updated = await page.request.patch(endpoint, {
		headers: { Origin: app.origin },
		data: { ...draft, expectedRevision: saved.revision }
	});
	await expect(updated).toBeOK();

	const query = `dossier=${assessmentId}&section=consignes`;
	const previewPath = `${app.origin}/enseignant/modules/${moduleId}/publication`;
	await page.goto(`${previewPath}?contexte=${contextId}&${query}#review-${contextId}-dossiers`);
	const publish = page
		.getByRole('group', { name: 'Actions de publication', exact: true })
		.getByRole('button', { name: 'Approuver les contenus et activer la diffusion', exact: true });
	await expect(publish).toBeEnabled();
	const preview = page.getByRole('region', { name: 'Contenu de l’aperçu, défilement au clavier' });
	await expect(preview.getByRole('link', { name: subjectLabel, exact: true })).toHaveCount(1);
	const previewLink = preview.getByRole('link', { name: introLabel, exact: true });
	await expect(previewLink).toHaveAttribute('href', /ancre=festival-releves/, { timeout: 5000 });
	await previewLink.click();
	await expect(preview.getByRole('heading', { name: 'Relevés du festival', exact: true })).toBeFocused();

	await publish.click();
	await expect(page.locator('.publication-state')).toContainText(
		'Les contenus destinés aux étudiants sont actualisés à chaque enregistrement.'
	);
	await page.goto(`${app.origin}${selection.publicPath}?tab=dossiers&${query}`);
	await expect(page.getByRole('heading', { name: 'Sujet', exact: true })).toBeFocused();
	await expect(page.getByRole('link', { name: subjectLabel, exact: true })).toHaveCount(1);
	await page.getByRole('link', { name: introLabel, exact: true }).click();
	await expect(page).toHaveURL(/#festival-releves$/);
	await expect(page.getByRole('heading', { name: 'Relevés du festival', exact: true })).toBeFocused();
});

test('dossiers and case documents keep stable links and the filtered workshop list', async ({ app, page }, info) => {
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 375, height: 812 });
	await page.clock.setFixedTime(new Date('2026-12-02T12:00:00Z'));
	const snapshot = completeSnapshot();
	const documentId = randomUUID();
	const readme = '# Camille Martin\n\n## Portfolio\n\n[Consulter mon portfolio](URL_DU_PORTFOLIO)';
	const dossiers = snapshot.studentContent.dossiers!;
	const url = await publishFixture(app, {
		...snapshot,
		deadlines: snapshot.deadlines.filter((deadline) => deadline.assessmentId !== s2),
		studentContent: {
			...snapshot.studentContent,
			instructions: '',
			dossierGuidance: {
				gradingRules: 'Les retards sont comptés en jours calendaires.',
				pdfLayout: 'Arial 12 pt.',
				templateUrl: '/documents/gabarit-dossier.docx'
			},
			dossiers: [
				{
					...dossiers[1],
					semester: 'S2',
					instructions: '',
					subject: 'Étudie le festival ou un projet réel validé.',
					subjectReference: { label: 'Ouvrir le cas du festival', documentId, sectionId: 'festival-brief' },
					submission: {
						body: 'Consulte « Mise en page du PDF ». ',
						platform: 'Teams',
						assignmentLabel: 'Étude du festival',
						assignmentUrl: 'https://teams.microsoft.com/l/task/123'
					}
				},
				{
					...dossiers[0],
					semester: 'S1',
					instructions: '',
					subject: 'Présente ton parcours.',
					instructionsSupplement: 'Portfolio obligatoire hors barème.\n\n```markdown\n' + readme + '\n```',
					submission: { body: `- Nomme ton fichier ${firstFile}.\n- Rédige 4 à 6 pages.\n\nVérifie ton PDF.` }
				}
			],
			exercises: snapshot.studentContent.exercises.map((workshop) =>
				workshop.id === filterWorkshop
					? {
							...workshop,
							links: ['festival-brief', 'festival-changement-de-salle'].map((sectionId) => ({
								label: 'Consulter le cas',
								target: { kind: 'reference' as const, documentId, sectionId }
							}))
						}
					: workshop
			),
			referenceDocuments: [
				{
					id: randomUUID(),
					title: 'Cas Pixel',
					semester: 'S2',
					status: 'published',
					sections: [{ id: 'pixel', markdown: '## Données Pixel' }]
				},
				{
					id: documentId,
					title: 'Cas du festival · Dossier S2',
					semester: 'S2',
					status: 'published',
					sections: [
						{
							id: 'festival-brief',
							markdown: [
								'## Demande du festival',
								'Le programme doit rester à jour.',
								'[Voir le détail des séances](#festival-seances)',
								'[Ancien titre](#festival-ancien-titre)'
							].join('\n\n'),
							legacyAnchors: ['pixel-manette']
						},
						{
							id: 'festival-changement-de-salle',
							markdown:
								'## Changement de salle {#festival-ancien-titre}\n\n### Séances déplacées {#festival-seances}\n\nTrois séances sont déplacées.',
							collapsed: true
						}
					]
				}
			]
		}
	});

	await page.goto(url);
	await page.getByRole('region', { name: 'Prochaine échéance' }).getByRole('link').click();
	await expect(page.getByRole('heading', { name: 'Remise', exact: true })).toBeFocused();
	await expect(page).toHaveURL(new RegExp(`tab=dossiers&dossier=${s1}&section=remise`));
	await expect(page.getByText(`Nomme ton fichier ${firstFile}.`, { exact: true })).toHaveJSProperty('tagName', 'LI');
	await expect(page.getByText('Vérifie ton PDF.', { exact: true })).toHaveJSProperty('tagName', 'P');
	await expect(page.getByRole('link', { name: /Ouvrir le devoir dans Teams/ })).toHaveCount(0);
	await expect(page.getByText('Règles de notation et de retard', { exact: true })).toHaveCount(1);
	await expect(page.locator('pre code').filter({ hasText: 'URL_DU_PORTFOLIO' })).toHaveJSProperty(
		'textContent',
		readme
	);
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
	await page.getByRole('button', { name: 'Copier le code', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Code copié', exact: true })).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(readme);

	await page.goto(`${url}?tab=remise&dossier=${s2}&section=consignes`);
	await expect(page.getByRole('heading', { name: 'Sujet', exact: true })).toBeFocused();
	const group = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: /Famille 1/ }) });
	await expect(group.getByRole('heading', { name: /Famille 1/ })).toBeVisible();
	const partial = group.getByText('Maîtrise partielle.', { exact: true }).first();
	await expect(partial).toBeHidden();
	const criteria = group.locator('summary');
	await criteria.focus();
	await expect(criteria).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(partial).toBeVisible();
	await page.getByRole('navigation', { name: 'Dans ce dossier' }).getByRole('link', { name: 'Remise' }).click();
	await expect(page.getByText('L’échéance n’est pas encore indiquée.')).toBeVisible();
	await expect(page.getByRole('link', { name: /Ouvrir le devoir dans Teams/ })).toHaveAttribute(
		'href',
		'https://teams.microsoft.com/l/task/123'
	);
	await chooseTab(page, 'Supports du cours');
	await page.getByLabel('Afficher', { exact: true }).selectOption('S2');
	await page.getByRole('searchbox').fill('Pixel');
	await expect(page.getByRole('link', { name: 'Cas du festival · Dossier S2', exact: true })).toBeHidden();
	await chooseTab(page, 'Dossiers et remises');
	await page.getByRole('link', { name: 'Ouvrir le dossier S2', exact: true }).first().click();
	await page.getByRole('link', { name: 'Ouvrir le cas du festival' }).click();
	await expect(page.getByRole('heading', { name: 'Demande du festival', exact: true })).toBeFocused();
	await expect(page.getByRole('link', { name: 'Retour au dossier S2', exact: true })).toBeVisible();
	await page
		.getByRole('navigation', { name: 'Dans ce document' })
		.getByRole('link', { name: 'Changement de salle' })
		.click();
	await expect(page).toHaveURL(/#festival-changement-de-salle$/);
	await expect(page.getByText('Trois séances sont déplacées.')).toBeVisible();
	await page.reload();
	await expect(page.getByText('Trois séances sont déplacées.')).toBeVisible();
	await page.getByRole('link', { name: 'Retour au dossier S2', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Sujet', exact: true })).toBeFocused();
	await expect(page.getByRole('link', { name: 'Ouvrir le cas du festival' })).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`dossier=${s2}&section=consignes`));

	await page.goto(`${url}?tab=supports&q=Pixel&scope=S2&page=2`);
	const pixelCase = page.getByRole('link', { name: 'Cas Pixel', exact: true });
	await pixelCase.click();
	await expect(page.getByRole('heading', { name: 'Cas Pixel', exact: true })).toBeVisible();
	await page.reload();
	await page.getByRole('link', { name: 'Retour aux supports', exact: true }).click();
	await expect(page.getByRole('searchbox')).toHaveValue('Pixel');
	await expect(page.getByLabel('Afficher', { exact: true })).toHaveValue('S2');
	await expect(page).toHaveURL(/page=2/);
	await expect(pixelCase).toBeFocused();

	for (const origin of ['', '&origine=unknown', '&origine=supports']) {
		await page.goto(`${url}?tab=supports&doc=${documentId}&q=Pixel&scope=S2${origin}`);
		await page.getByRole('link', { name: 'Retour aux supports', exact: true }).click();
		await expect(page.getByRole('link', { name: 'Cas du festival · Dossier S2', exact: true })).toBeFocused();
	}

	await page.goto(`${url}?tab=supports&atelier=${filterWorkshop}`);
	const related = page.getByRole('link', { name: 'Consulter le cas', exact: true });
	await expect(related).toHaveCount(2);
	await expect(related.nth(1)).toHaveAttribute('href', /#festival-changement-de-salle$/);
	await expect(page.getByText('Trois séances sont déplacées.')).toBeHidden();
	await page.goto(`${url}?tab=supports&doc=${documentId}#festival-changement-de-salle`);
	await expect(page.getByText('Trois séances sont déplacées.')).toBeVisible();
	await page.goto(`${url}?tab=consignes#pixel-manette`);
	await expect(page.getByRole('heading', { name: 'Demande du festival', exact: true })).toBeFocused();

	await page.goto(`${url}?tab=supports&q=festival&scope=S2`);
	await expect(page.getByRole('heading', { name: 'Cas et données', exact: true })).toBeVisible();
	const referenceLink = page.getByRole('link', { name: 'Cas du festival · Dossier S2', exact: true });
	await referenceLink.click();
	await expect(page.getByRole('heading', { name: 'Cas du festival · Dossier S2', exact: true })).toBeFocused();
	const detailsLink = page.getByRole('link', { name: 'Voir le détail des séances', exact: true });
	const detailsHeading = page.getByRole('heading', { name: 'Séances déplacées', exact: true });
	await expect(page.getByText('Ancien titre', { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Ancien titre', exact: true })).toHaveCount(0);
	await expect(detailsHeading).toBeHidden();
	await expect(detailsLink).toHaveAttribute('href', /#festival-seances$/);
	await detailsLink.press('Enter');
	await expect(page).toHaveURL(/#festival-seances$/);
	await expect(detailsHeading).toBeFocused();
	await page.reload();
	await expect(detailsHeading).toBeFocused();
	await page.getByRole('link', { name: 'Retour aux supports', exact: true }).click();
	await expect(page.getByRole('searchbox')).toHaveValue('festival');
	await expect(page.getByLabel('Afficher', { exact: true })).toHaveValue('S2');
	await expect(referenceLink).toBeFocused();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
		page.viewportSize()!.width
	);
});

test('dossier Markdown links focus rendered instruction and supplement headings after reload', async ({
	app,
	page
}) => {
	const snapshot = completeSnapshot();
	snapshot.studentContent.dossiers = snapshot.studentContent.dossiers!.map((dossier) =>
		dossier.assessmentId === s1
			? {
					...dossier,
					subject: '### Présentation du sujet {#titre-sujet}',
					instructions: [
						'[Voir les pièces complémentaires](#pieces-complementaires)',
						'## Consigne principale {#consigne-principale}',
						'Lire le dossier.',
						'## Barème {#titre-bareme}',
						'### Note de notation {#note-notation}',
						'Précisions sur la notation.',
						'### Famille 1 {#titre-famille}'
					].join('\n\n'),
					instructionsSupplement: [
						'### Pièces complémentaires {#pieces-complementaires}',
						'[Revenir à la consigne principale](#consigne-principale)',
						'[Lire la note de notation](#note-notation)',
						'[Revenir à la présentation du sujet](#titre-sujet)',
						'[Cible du barème](#titre-bareme)',
						'[Cible du groupe](#titre-famille)'
					].join('\n\n')
				}
			: dossier
	);
	const url = await publishFixture(app, snapshot);
	await page.goto(`${url}?tab=dossiers&dossier=${s1}&section=consignes`);
	await expect(page.getByRole('heading', { name: 'Sujet', exact: true })).toBeFocused();
	await expect(page.getByRole('heading', { name: 'Dossier S1', exact: true })).toBeVisible();
	const supplementHeading = page.getByRole('heading', { name: 'Pièces complémentaires', exact: true });
	await expect(supplementHeading).toHaveAttribute('id', 'pieces-complementaires');

	const mainLink = page.getByRole('link', { name: 'Revenir à la consigne principale', exact: true });
	await expect(mainLink).toHaveAttribute('href', /#consigne-principale$/);
	const supplementLink = page.getByRole('link', { name: 'Voir les pièces complémentaires', exact: true });
	await expect(supplementLink).toHaveAttribute('href', /#pieces-complementaires$/);
	await supplementLink.press('Enter');
	await expect(page).toHaveURL(
		(location) => location.searchParams.get('dossier') === s1 && location.hash === '#pieces-complementaires'
	);
	await expect(supplementHeading).toBeFocused();

	await page.reload();
	await expect(page.getByRole('heading', { name: 'Dossier S1', exact: true })).toBeVisible();
	await expect(supplementHeading).toBeFocused();
	await expect(page.getByText('Ce lien ne mène plus à une fiche du module.')).toHaveCount(0);
	await mainLink.press('Enter');
	await expect(page.getByRole('heading', { name: 'Consigne principale', exact: true })).toBeFocused();
	await page.getByRole('link', { name: 'Lire la note de notation', exact: true }).press('Enter');
	await expect(page.getByRole('heading', { name: 'Note de notation', exact: true })).toBeFocused();

	await page.getByRole('link', { name: 'Revenir à la présentation du sujet', exact: true }).press('Enter');
	await expect(page.getByRole('heading', { name: 'Présentation du sujet', exact: true })).toBeFocused();

	await expect(page.locator('#titre-bareme, #titre-famille')).toHaveCount(0);
	for (const text of ['Cible du barème', 'Cible du groupe']) {
		await expect(page.getByText(text, { exact: true })).toBeVisible();
		await expect(page.getByRole('link', { name: text, exact: true })).toHaveCount(0);
	}
});

test('dossier subjects link to explicit headings within and across dossiers', async ({ app, page }) => {
	const snapshot = completeSnapshot();
	snapshot.studentContent.dossiers = snapshot.studentContent.dossiers!.map((dossier) => ({
		...dossier,
		subject:
			dossier.assessmentId === s1
				? [
						'[Lire les exigences](#exigences-sujet)',
						`[Ouvrir le sujet du dossier S2](?tab=dossiers&dossier=${s2}#livrables-sujet)`,
						'[Ancre sans ID](#titre-sans-ancre)',
						'[Ancre réservée au dossier S2](#livrables-sujet)',
						'### Exigences du sujet {#exigences-sujet}',
						'### Titre sans ancre'
					].join('\n\n')
				: '### Livrables du sujet {#livrables-sujet}'
	}));
	const url = await publishFixture(app, snapshot);
	await page.goto(`${url}?tab=dossiers&dossier=${s1}&section=consignes`);
	const invalidDestination = page.getByText('Ce lien ne mène plus à une fiche du module.');
	const subjectHeading = page.getByRole('heading', { name: 'Exigences du sujet', exact: true });
	const localLink = page.getByRole('link', { name: 'Lire les exigences', exact: true });
	await expect(localLink).toHaveAttribute('href', /#exigences-sujet$/);
	await expect(subjectHeading).toHaveAttribute('id', 'exigences-sujet');
	await localLink.press('Enter');
	await expect(page).toHaveURL(
		(location) => location.searchParams.get('dossier') === s1 && location.hash === '#exigences-sujet'
	);
	await expect(subjectHeading).toBeFocused();
	await page.reload();
	await expect(subjectHeading).toBeFocused();
	await expect(invalidDestination).toHaveCount(0);

	await expect(page.getByRole('heading', { name: 'Titre sans ancre', exact: true })).toBeVisible();
	await expect(page.locator('#titre-sans-ancre')).toHaveCount(0);
	for (const text of ['Ancre sans ID', 'Ancre réservée au dossier S2']) {
		await expect(page.getByText(text, { exact: true })).toBeVisible();
		await expect(page.getByRole('link', { name: text, exact: true })).toHaveCount(0);
	}
	const otherLink = page.getByRole('link', { name: 'Ouvrir le sujet du dossier S2', exact: true });
	await otherLink.press('Enter');
	await expect(page).toHaveURL(
		(location) => location.searchParams.get('dossier') === s2 && location.hash === '#livrables-sujet'
	);
	await expect(page.getByRole('heading', { name: 'Dossier S2', exact: true })).toBeVisible();
	const otherHeading = page.getByRole('heading', { name: 'Livrables du sujet', exact: true });
	await expect(otherHeading).toBeFocused();
	await page.reload();
	await expect(otherHeading).toBeFocused();
	await expect(invalidDestination).toHaveCount(0);
});

test('shared dossier guidance opens explicit headings with or without a selected dossier', async ({ app, page }) => {
	const snapshot = completeSnapshot();
	const links = [
		'[Ouvrir les règles de notation](#evaluation-du-semestre)',
		'[Lire les exceptions de notation](#exceptions-notation)',
		'[Ouvrir le panneau PDF](#mise-en-page-du-pdf)',
		'[Lire les marges communes](#marges-communes)',
		'[Anciennes exceptions](#anciennes-exceptions)',
		'[Anciennes marges](#anciennes-marges)',
		'[Titre sans ancre](#titre-sans-ancre)'
	];
	snapshot.studentContent.instructions = [
		...links,
		'## Évaluation du semestre {#evaluation-du-semestre}',
		'### Anciennes exceptions {#anciennes-exceptions}',
		'## Mise en page du PDF {#mise-en-page-du-pdf}',
		'### Anciennes marges {#anciennes-marges}'
	].join('\n\n');
	snapshot.studentContent.dossiers = snapshot.studentContent.dossiers!.map((dossier) => ({
		...dossier,
		subject: dossier.assessmentId === s1 ? links.join('\n\n') : dossier.subject
	}));
	snapshot.studentContent.dossierGuidance = {
		gradingRules: [
			'## Notation commune {#evaluation-du-semestre}',
			'### Exceptions de notation {#exceptions-notation}'
		].join('\n\n'),
		pdfLayout: [
			'## Mise en forme {#mise-en-page-du-pdf}',
			'### Marges communes {#marges-communes}',
			'### Titre sans ancre'
		].join('\n\n')
	};
	const url = await publishFixture(app, snapshot);
	const warning = page.getByText('Ce lien ne mène plus à une fiche du module.');
	for (const dossier of [null, s1]) {
		await page.goto(`${url}?tab=dossiers${dossier ? `&dossier=${dossier}` : ''}`);
		for (const [summaryId, summaryLink, headingId, headingLink] of [
			[
				'evaluation-du-semestre',
				'Ouvrir les règles de notation',
				'exceptions-notation',
				'Lire les exceptions de notation'
			],
			['mise-en-page-du-pdf', 'Ouvrir le panneau PDF', 'marges-communes', 'Lire les marges communes']
		]) {
			const summary = page.locator(`summary#${summaryId}`);
			const disclosure = summary.locator('..');
			const heading = page.locator(`#${headingId}`);
			const link = page.getByRole('link', { name: headingLink, exact: true });
			await expect(link).toHaveAttribute('href', new RegExp(`#${headingId}$`));
			await expect(page.locator(`#${summaryId}`)).toHaveCount(1);
			await expect(disclosure).toHaveJSProperty('open', false);

			await page.getByRole('link', { name: summaryLink, exact: true }).click();
			await expect(summary).toBeFocused();
			await expect(disclosure).toHaveJSProperty('open', true);
			await summary.press('Space');
			await expect(disclosure).toHaveJSProperty('open', false);

			await link.click();
			await expect(page).toHaveURL(
				(location) => location.searchParams.get('dossier') === dossier && location.hash === `#${headingId}`
			);
			await expect(disclosure).toHaveJSProperty('open', true);
			await expect(heading).toBeFocused();
			await page.reload();
			await expect(disclosure).toHaveJSProperty('open', true);
			await expect(heading).toBeFocused();
			await expect(warning).toHaveCount(0);
			await summary.press('Space');
			await expect(disclosure).toHaveJSProperty('open', false);
			await link.click();
			await expect(disclosure).toHaveJSProperty('open', true);
			await expect(heading).toBeFocused();
		}
		await expect(page.locator('#anciennes-exceptions, #anciennes-marges, #titre-sans-ancre')).toHaveCount(0);
		for (const label of ['Anciennes exceptions', 'Anciennes marges', 'Titre sans ancre']) {
			await expect(page.getByRole('link', { name: label, exact: true })).toHaveCount(0);
		}
		if (dossier) await expect(page.getByRole('heading', { name: 'Dossier S1', exact: true })).toBeVisible();
	}
});

test('legacy guidance headings remain reachable below a selected dossier', async ({ app, page }) => {
	const snapshot = completeSnapshot();
	snapshot.studentContent.instructions = [
		'## Évaluation du semestre {#evaluation-du-semestre}',
		'### Justificatifs {#justificatifs}',
		'## Mise en page du PDF {#mise-en-page-du-pdf}',
		'### Limites du PDF {#limites-pdf}'
	].join('\n\n');
	snapshot.studentContent.dossiers = snapshot.studentContent.dossiers!.map((dossier) => ({
		...dossier,
		subject:
			dossier.assessmentId === s1
				? '[Lire les justificatifs](#justificatifs)\n\n[Lire les limites](#limites-pdf)'
				: dossier.subject
	}));
	const url = await publishFixture(app, snapshot);
	await page.goto(`${url}?tab=dossiers&dossier=${s1}`);
	for (const [label, anchor] of [
		['Lire les justificatifs', 'justificatifs'],
		['Lire les limites', 'limites-pdf']
	]) {
		await page.getByRole('link', { name: label, exact: true }).click();
		await expect(page).toHaveURL(
			(location) => location.searchParams.get('dossier') === s1 && location.hash === `#${anchor}`
		);
		await expect(page.locator(`#${anchor}`)).toBeFocused();
	}
	await page.reload();
	await expect(page.locator('#limites-pdf')).toBeFocused();
	await expect(page.getByText('Ce lien ne mène plus à une fiche du module.')).toHaveCount(0);
});

test('students can follow and reload exact course targets with the timetable and submission details', async ({
	app,
	page
}, info) => {
	page.setDefaultTimeout(15000);
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 375, height: 812 });
	await page.clock.setFixedTime(new Date('2026-12-02T12:00:00Z'));
	const url = await publishFixture(app, completeSnapshot());
	await page.goto(url);
	await expect(page.getByText('Semestre 1 · Préparer des preuves.')).toBeVisible();
	await expect(page.getByText('Semestre 2 · Monter un dossier.')).toBeVisible();
	await expect(page.getByText('Diaporama de test')).toHaveCount(0);

	for (const [semester, content, totals] of [
		['S1', 'Preuves à réunir', [16, 4, 20]],
		['S2', 'Les cinq pièces à remettre', [8, 6, 10, 6, 10]]
	] as const) {
		await page
			.getByRole('link', { name: `Ouvrir le dossier ${semester}`, exact: true })
			.first()
			.press('Enter');
		await expect(page.getByRole('heading', { name: content, exact: true })).toBeVisible();
		const dossier = page.getByRole('navigation', { name: 'Dans ce dossier' });
		await dossier.getByRole('link', { name: 'À rendre et notation', exact: true }).press('Enter');
		await expect(page.getByRole('heading', { name: 'À rendre et notation', exact: true })).toBeFocused();
		await expect(page.getByText(`${semester === 'S1' ? 10 : 15} critères · 40 points`, { exact: true })).toHaveCount(1);
		for (const [index, points] of totals.entries()) {
			await expect(page.getByRole('heading', { name: `Famille ${index + 1} ${points} points` })).toBeVisible();
		}
		await expect(page.getByText('Vérification', { exact: true })).toHaveCount(1);
	}
	const pieces = page.getByText('Décrire la pièce 5.', { exact: true });
	await expect(pieces).toBeVisible();
	await page.getByRole('navigation', { name: 'Dans ce dossier' }).getByRole('link', { name: 'Remise' }).click();
	const submissionHeading = page.getByRole('heading', { name: 'Remise', exact: true });
	await expect(submissionHeading).toBeFocused();
	const submissionPanel = submissionHeading.locator('..');
	await expect(submissionPanel.getByText(secondDeadline, { exact: true })).toBeVisible();
	await expect(submissionPanel.getByText(secondFile, { exact: true })).toBeVisible();
	await expect(submissionPanel.getByText('Longueur du corps · 6 à 8 pages.', { exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Lire le brief Passerelle' }).click();
	await expect(page.getByRole('heading', { name: 'Demande de l’association Passerelle' })).toBeFocused();
	expect(await pieces.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(0);
	await page.getByRole('link', { name: 'Voir les relevés Passerelle' }).click();
	await expect(page.getByRole('heading', { name: 'Relevés du cas Passerelle' })).toBeFocused();
	await expect(page.getByRole('link', { name: 'Télécharger le classeur' })).toHaveCount(0);
	await page.getByRole('link', { name: 'Ouvrir l’atelier sur le filtre' }).click();
	await expect(page.getByRole('heading', { name: 'Passerelle · Arbitrer une demande de filtre' })).toBeFocused();

	await page.getByRole('link', { name: 'Voir les modalités de remise', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Remise', exact: true })).toBeFocused();
	await expect(page.getByText(firstFile, { exact: true }).filter({ visible: true })).toBeInViewport();
	await expect(page.getByText(firstDeadline, { exact: true }).filter({ visible: true }).last()).toBeVisible();
	await expect(page.getByText('Vérifier les liens.', { exact: true })).toHaveJSProperty('tagName', 'LI');
	await page.getByRole('link', { name: 'consignes de mise en page', exact: true }).press('Enter');
	const summary = page.getByText('Mise en page du PDF', { exact: true });
	await expect(summary).toBeFocused();
	await expect(page.getByText('Arial 12 pt.')).toBeVisible();
	await summary.press('Space');
	await expect(page.getByText('Arial 12 pt.')).toBeHidden();
	await summary.press('Enter');
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Télécharger le gabarit de dossier (.docx)' }).click();
	expect((await download).suggestedFilename()).toBe('gabarit-dossier.docx');

	await page.getByRole('link', { name: 'Retour aux dossiers', exact: true }).click();
	for (const [semester, date] of [
		['S1', firstDeadline],
		['S2', secondDeadline]
	] as const) {
		const card = page
			.getByRole('region', { name: 'Dossiers et remises' })
			.getByRole('listitem')
			.filter({ has: page.getByRole('heading', { name: `Dossier ${semester}`, exact: true }) });
		await expect(card.getByText(date)).toBeVisible();
		await expect(card.getByRole('link', { name: new RegExp(`Ouvrir le dossier ${semester}`) })).toBeVisible();
	}
	await expect(page.getByRole('link', { name: /Ouvrir le devoir dans Teams/ })).toHaveCount(0);

	await chooseTab(page, 'Supports du cours');
	await page.getByRole('searchbox').fill('Pixel');
	await page.getByLabel('Afficher', { exact: true }).selectOption('S2');
	for (const [id, label] of pixelWorkshops) {
		await page.getByRole('link', { name: label, exact: true }).click();
		await expect(page.getByRole('heading', { name: label, exact: true })).toBeFocused();
		await expect(page).toHaveURL(new RegExp(`atelier=${id}`));
		await page.getByRole('link', { name: 'Ouvrir le brief Pixel & Manette' }).click();
		await expect(
			page.getByRole('heading', { name: 'Pixel & Manette · Commande du premier site de vente' })
		).toBeFocused();
		await page.goBack();
		await expect(page.getByRole('heading', { name: label, exact: true })).toBeFocused();
		if (id === followUp) {
			await page.getByRole('link', { name: 'Voir les relevés de suivi' }).press('Enter');
			const annex = page.getByRole('heading', { name: 'Annexe 3 · Relevés', exact: true });
			await expect(annex).toBeFocused();
			await page.reload();
			await expect(annex).toBeInViewport();
			await expect(annex).toBeFocused();
			if (info.project.name === 'mobile') {
				const scroll = page.getByRole('region', { name: 'Défilement horizontal du tableau · Annexe 3 · Relevés' });
				await scroll.focus();
				await scroll.press('ArrowRight');
				await expect.poll(() => scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
			}
			await page.goBack();
			await expect(page.getByRole('heading', { name: label, exact: true })).toBeFocused();
		}
		await page.getByRole('link', { name: 'Retour aux supports', exact: true }).click();
		await expect(page.getByRole('searchbox')).toHaveValue('Pixel');
		await expect(page.getByLabel('Afficher', { exact: true })).toHaveValue('S2');
	}
	await page.getByRole('button', { name: 'Suivant' }).click();
	const last = page.getByRole('list', { name: 'Ateliers disponibles' }).getByRole('link').first();
	await last.click();
	await page.getByRole('link', { name: 'Retour aux supports', exact: true }).click();
	await expect(page).toHaveURL(/page=2/);
	await expect(last).toBeFocused();

	await chooseTab(page, 'Vu en cours / à faire');
	await page.getByRole('link', { name: 'Séance du 18 novembre' }).click();
	await expect(page.getByRole('heading', { name: 'Vu en cours', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: /la trame/ })).toHaveAttribute('href', 'https://example.test/trame');
	await expect(page.getByText(/9 h à 12 h 30/)).toHaveCount(0);
	await page.getByRole('link', { name: 'Retour aux séances' }).click();
	for (const [title, time, workshop] of [
		['Organisation personnelle', '09 h 00', 'Organisation du matin'],
		['Organiser sa première veille', '13 h 30', 'Veille de l’après-midi']
	]) {
		await page.getByRole('link', { name: title, exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Programme', exact: true })).toBeVisible();
		await expect(page.getByText(`3 décembre 2026 · ${time}`)).toBeVisible();
		await page.getByRole('link', { name: workshop, exact: true }).click();
		await expect(page.getByRole('heading', { name: workshop, exact: true })).toBeFocused();
		await page.goBack();
		await expect(page.getByRole('heading', { name: title, exact: true })).toBeFocused();
		await page.getByRole('link', { name: 'Retour aux séances' }).click();
	}
	await page.getByRole('link', { name: 'Organiser sa première veille' }).click();
	await page.getByRole('link', { name: 'Ouvrir les ressources de veille' }).click();
	await expect(page.getByRole('heading', { name: 'Veille', exact: true })).toBeFocused();
	await expect(page.getByRole('link', { name: /example.test\/rss/ })).toHaveAttribute(
		'href',
		'https://example.test/rss'
	);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
		page.viewportSize()!.width
	);
	await page.goto(`${url}?tab=suivi&seance=${planning}`);
	await expect(page.getByText('Commencer le plan du dossier.')).toBeVisible();
	await expect(page.getByRole('link', { name: pixelWorkshops[1][1] })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Ouvrir le dossier S2' })).toHaveCount(2);
	await page.goto(`${url}?tab=suivi&seance=${sourceMapping}`);
	await expect(page.getByText('Cette semaine, noter les sources.')).toHaveJSProperty('tagName', 'LI');
	await expect(page.getByText('La semaine suivante, comparer les synthèses.')).toHaveJSProperty('tagName', 'LI');
});

test('older text-only reading retains its rubric, lists, and honest missing destinations', async ({
	app,
	page
}, info) => {
	page.setDefaultTimeout(15000);
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 375, height: 812 });
	const snapshot = baseSnapshot();
	const url = await publishFixture(app, snapshot);
	await page.goto(`${url}?tab=consignes&dossier=absent`);
	await expect(page.getByText('Aucune consigne ni aucun barème n’est indiqué pour le moment.')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Retour à l’accueil du module' })).toBeVisible();
	await chooseTab(page, 'Ressources complémentaires');
	await expect(page.getByText('Aucune ressource complémentaire n’est indiquée pour le moment.')).toBeVisible();
	await publishFixture(app, {
		...snapshot,
		rubric: [project(oldAssessment, 'Dossier historique', [])],
		deadlines: [
			{
				assessmentId: oldAssessment,
				label: 'Dossier historique',
				dueAt: '2027-01-23T22:59:59.999Z',
				submissionInstructions: `- **Nom du fichier** : \`${singleFile}\`\n- **Longueur du corps** : 3 à 5 pages\n- **Devoir Teams** : [Remise de janvier](https://teams.microsoft.com/l/task/123)\n- Signer le dossier.`
			}
		],
		studentContent: {
			...snapshot.studentContent,
			dossiers: [
				{
					assessmentId: oldAssessment,
					instructions: 'Consigne ancienne.\n\n## Barème\n\n- Preuve : 3 points.\n- Cohérence : 2 points.',
					resourceIds: []
				}
			]
		}
	});
	await page.goto(`${url}?tab=consignes&dossier=${oldAssessment}&section=bareme`);
	await expect(page.getByRole('heading', { name: 'À rendre et notation', exact: true })).toBeFocused();
	await expect(page.getByText('Preuve : 3 points.')).toHaveJSProperty('tagName', 'LI');
	await expect(page.getByText('Cohérence : 2 points.')).toHaveJSProperty('tagName', 'LI');
	await page.getByRole('link', { name: 'Remise', exact: true }).click();
	await expect(page.getByText('Signer le dossier.')).toHaveJSProperty('tagName', 'LI');
	await expect(page.getByRole('link', { name: /Ouvrir le devoir dans Teams/ })).toHaveAttribute(
		'href',
		'https://teams.microsoft.com/l/task/123'
	);
});

test('standalone deadlines retain complete submission instructions', async ({ app, page }) => {
	const snapshot = baseSnapshot();
	const dueAt = '2027-01-23T22:59:59.999Z';
	const teamsUrl = 'https://teams.microsoft.com/l/task/123';
	const cases = [
		['Déposer le projet', '- **Nom du fichier** : `exemple.pdf`', 'Nom du fichier'],
		['Déposer le rapport', '- **Longueur du corps** : 3 à 5 pages', 'Longueur du corps']
	] as const;
	const rubrics = cases.map(([title]) => project(randomUUID(), title, []));
	const url = await publishFixture(app, {
		...snapshot,
		rubric: rubrics,
		deadlines: cases.map(([label, field], index) => ({
			assessmentId: rubrics[index].assessmentId,
			label,
			dueAt,
			submissionInstructions: [
				field,
				'- **Devoir Teams** : [Remise de janvier](' + teamsUrl + ')',
				'- Signer le dossier.'
			].join('\n')
		}))
	});
	await page.goto(url + '?tab=remise');
	for (const [label, , fieldLabel] of cases) {
		const deadline = page.getByRole('article').filter({ has: page.getByRole('heading', { name: label, exact: true }) });
		await expect(deadline.locator('time')).toHaveAttribute('datetime', dueAt);
		await expect(deadline.getByRole('link', { name: /Ouvrir le devoir dans Teams/ })).toHaveAttribute('href', teamsUrl);
		await expect(deadline.getByText('Signer le dossier.', { exact: true })).toBeVisible({ timeout: 5000 });
		await expect(deadline.getByText(fieldLabel, { exact: false })).toHaveCount(1);
	}
});

test('the course deadline follows the Paris date through the cutoff and a return from background', async ({
	app,
	page,
	request
}) => {
	const first = new Date('2099-01-23T22:59:00.000Z');
	const second = new Date('2099-01-23T23:00:00.000Z');
	const deadlines = [
		{ assessmentId: s1, label: 'Premier dossier', dueAt: first.toISOString(), submissionInstructions: '' },
		{ assessmentId: s2, label: 'Second dossier', dueAt: second.toISOString(), submissionInstructions: '' }
	];
	const url = await publishFixture(app, {
		...baseSnapshot(),
		rubric: deadlines.map(({ assessmentId, label }) => project(assessmentId, label, [])),
		deadlines
	});

	const serverResponse = await request.get(url);
	expect(serverResponse.ok()).toBe(true);
	const html = await serverResponse.text();
	expect(html).toContain('aria-label="Prochaine échéance"');
	expect(html).toContain(first.toISOString());
	expect(html).toContain('23 janvier 2099, 23 h 59');

	await page.clock.install({ time: first.getTime() - 60_000 });
	await page.goto(url);
	await chooseTab(page, 'Ressources complémentaires');
	await chooseTab(page, 'Supports du cours');
	await page.clock.pauseAt(first.getTime() - 1_000);
	const upcoming = page.getByRole('region', { name: 'Prochaine échéance', exact: true });
	await expect(upcoming).toContainText('Premier dossier');
	await expect(upcoming.locator('time')).toHaveAttribute('datetime', first.toISOString());

	await page.clock.runFor(1_000);
	await expect(upcoming).toContainText('Premier dossier');
	await page.clock.runFor(1);
	await expect(upcoming).toContainText('Second dossier', { timeout: 5000 });
	await expect(upcoming.locator('time')).toHaveAttribute('datetime', second.toISOString());

	const setVisible = (visible: boolean) =>
		page.evaluate((value) => {
			Object.defineProperty(document, 'visibilityState', { configurable: true, value: value ? 'visible' : 'hidden' });
			document.dispatchEvent(new Event('visibilitychange'));
		}, visible);
	await setVisible(false);
	await page.clock.setSystemTime(second.getTime() + 1);
	await setVisible(true);
	const previous = page.getByRole('region', { name: 'Dernière échéance', exact: true });
	await expect(previous).toContainText('Second dossier · échéance passée');
	await expect(previous.locator('time')).toHaveText('24 janvier 2099, 00 h 00');
});

test('bare Markdown anchors retain the workshop or lesson and focus the target', async ({ app, page }) => {
	const snapshot = baseSnapshot();
	const workshop = exercise(
		randomUUID(),
		'Atelier avec ancres',
		['[Voir les détails](#details)', '## Détails', 'Les détails de l’atelier.'].join('\n\n')
	);
	const lessonId = randomUUID();
	const linkToTask = '[Aller au travail à rendre](#travail-a-rendre)';
	const task = '## Travail à rendre {#travail-a-rendre}\n\nPréparer les notes.';
	const url = await publishFixture(app, {
		...snapshot,
		studentContent: { ...snapshot.studentContent, exercises: [workshop] },
		recap: linkToTask,
		toDo: task,
		lessonNotes: [
			{
				id: lessonId,
				label: 'Séance avec ancres',
				startsAt: '2026-11-18T08:00:00Z',
				recap: linkToTask + '\n\n## Préparation\n\nVérifier le plan.',
				toDo: task + '\n\n[Revenir à la préparation](#preparation)'
			}
		]
	});
	for (const [query, detailTitle, label, title, anchor] of [
		['tab=supports&atelier=' + workshop.id, workshop.title, 'Voir les détails', 'Détails', 'details'],
		[
			'tab=suivi&seance=' + lessonId,
			'Séance avec ancres',
			'Aller au travail à rendre',
			'Travail à rendre',
			'travail-a-rendre'
		],
		[
			'tab=suivi&seance=general',
			'Récapitulatif général',
			'Aller au travail à rendre',
			'Travail à rendre',
			'travail-a-rendre'
		]
	] as const) {
		const detail = url + '?' + query;
		await page.goto(detail);
		// The initial detail focus confirms that the public reader has hydrated.
		await expect(page.getByRole('heading', { name: detailTitle, exact: true })).toBeFocused();
		await page.getByRole('link', { name: label, exact: true }).click();
		await expect(page).toHaveURL(detail + '#' + anchor, { timeout: 5000 });
		const target = page.getByRole('heading', { name: title, exact: true });
		await expect(target).toHaveAttribute('id', anchor);
		await expect(target).toBeFocused();
		if (query.includes(lessonId)) {
			await page.getByRole('link', { name: 'Revenir à la préparation', exact: true }).click();
			await expect(page).toHaveURL(detail + '#preparation');
			await expect(page.getByRole('heading', { name: 'Préparation', exact: true })).toBeFocused();
		}
	}

	// Keep the initial reader module pending so the lesson link is handled natively.
	const readerModule = '**/src/lib/components/publication/PublicCourse.svelte*';
	const readerRequested = Promise.withResolvers<void>();
	const releaseReader = Promise.withResolvers<void>();
	await page.context().route(
		readerModule,
		async (route) => {
			readerRequested.resolve();
			await releaseReader.promise;
			await route.fallback();
		},
		{ times: 1 }
	);
	const lessonUrl = url + '?tab=suivi&seance=' + lessonId;
	try {
		await page.goto(lessonUrl, { waitUntil: 'domcontentloaded' });
		await readerRequested.promise;
		await page.getByRole('link', { name: 'Aller au travail à rendre', exact: true }).click();
		await expect(page).toHaveURL(lessonUrl + '#travail-a-rendre');
	} finally {
		releaseReader.resolve();
	}
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('heading', { name: 'Travail à rendre', exact: true })).toBeFocused();

	await activate(page, app);
	const { publicationModule: moduleId, publicationContext: contextId } = app.ids;
	const endpoint = app.origin + '/api/teaching/modules/' + moduleId;
	const saved = moduleDetailSchema.parse(await (await page.request.get(endpoint)).json());
	const draft = editableModule(saved);
	const studentContent = draft.studentContent ?? snapshot.studentContent;
	draft.studentContent = { ...studentContent, exercises: [...studentContent.exercises, workshop] };
	const updated = await page.request.patch(endpoint, {
		headers: { Origin: app.origin },
		data: { ...draft, expectedRevision: saved.revision }
	});
	expect(updated.ok()).toBe(true);
	const previewHash = '#review-' + contextId + '-supports';
	await page.goto(
		app.origin +
			'/enseignant/modules/' +
			moduleId +
			'/publication?contexte=' +
			contextId +
			'&atelier=' +
			workshop.id +
			previewHash
	);
	await expect(
		page.getByRole('button', { name: /^(Publier pour cette classe|Publier la mise à jour|Dépublier)$/ }).first()
	).toBeEnabled();
	const preview = page.getByRole('region', { name: 'Contenu de l’aperçu, défilement au clavier' });
	await preview.getByRole('link', { name: 'Voir les détails', exact: true }).click();
	await expect(page).toHaveURL(
		(current) =>
			current.searchParams.get('atelier') === workshop.id &&
			current.searchParams.get('ancre') === 'details' &&
			current.hash === previewHash
	);
	const previewTarget = preview.getByRole('heading', { name: 'Détails', exact: true });
	await expect(previewTarget).toHaveAttribute('id', 'review-' + contextId + '-details');
	await expect(previewTarget).toBeFocused();
	await page.reload();
	await expect(previewTarget).toBeFocused();
});

test('PDF layout subsection opens its disclosure and receives focus on click and reload', async ({ app, page }) => {
	const snapshot = baseSnapshot();
	const instructions = [
		'## Consignes du dossier',
		'[Ouvrir la mise en page](#mise-en-page-du-pdf)',
		'[Lire les marges](#marges)',
		'### Mise en page du PDF {#mise-en-page-du-pdf}',
		'#### Marges {#marges}',
		'Laisser 2,5 cm de marge.'
	].join('\n\n');
	const url = await publishFixture(app, {
		...snapshot,
		studentContent: { ...snapshot.studentContent, instructions }
	});

	const checkLayout = async (prefix: string, preview: boolean) => {
		const summary = page.locator('#' + prefix + 'mise-en-page-du-pdf');
		const disclosure = summary.locator('..');
		const target = page.locator('#' + prefix + 'marges');
		const checkTarget = async (action: string) => {
			await expect.soft(disclosure, action + ': disclosure').toHaveJSProperty('open', true, { timeout: 2500 });
			await expect.soft(target, action + ': title visibility').toBeVisible({ timeout: 2500 });
			await expect.soft(target, action + ': title focus').toBeFocused({ timeout: 2500 });
			await expect.soft(target, action + ': title viewport').toBeInViewport({ timeout: 2500 });
		};
		await expect(disclosure).toHaveJSProperty('open', false);
		await page.getByRole('link', { name: 'Ouvrir la mise en page', exact: true }).click();
		await expect(summary).toBeFocused();
		await expect(disclosure).toHaveJSProperty('open', true);
		await summary.press('Space');
		await expect(disclosure).toHaveJSProperty('open', false);

		await page.getByRole('link', { name: 'Lire les marges', exact: true }).click();
		await expect(page).toHaveURL((current) =>
			preview ? current.searchParams.get('ancre') === 'marges' : current.hash === '#marges'
		);
		await checkTarget(preview ? 'preview click' : 'public click');
		await page.reload();
		await checkTarget(preview ? 'preview reload' : 'public reload');
	};

	await page.goto(url + '?tab=consignes');
	await page.waitForLoadState('networkidle');
	await checkLayout('', false);

	await activate(page, app);
	const { publicationModule: moduleId, publicationContext: contextId } = app.ids;
	const endpoint = app.origin + '/api/teaching/modules/' + moduleId;
	const saved = moduleDetailSchema.parse(await (await page.request.get(endpoint)).json());
	const draft = editableModule(saved);
	draft.studentContent = { ...snapshot.studentContent, instructions };
	const updated = await page.request.patch(endpoint, {
		headers: { Origin: app.origin },
		data: { ...draft, expectedRevision: saved.revision }
	});
	expect(updated.ok()).toBe(true);
	const reviewPrefix = 'review-' + contextId + '-';
	await page.goto(
		app.origin +
			'/enseignant/modules/' +
			moduleId +
			'/publication?contexte=' +
			contextId +
			'#' +
			reviewPrefix +
			'consignes'
	);
	await page.waitForLoadState('networkidle');
	await checkLayout(reviewPrefix, true);
});
