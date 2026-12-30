import { readFormActionReceipt } from './support/form-actions.js';
import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test as base, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import type { BrowserFixture } from './support/process.js';
import { moduleDetailSchema } from '../../src/lib/domain/teaching.js';
import { rubricUpdateSchema } from '../../src/lib/domain/grading.js';
import { publicationReceiptSchema } from '../../src/lib/domain/publication.js';
import type { StudentContent } from '../../src/lib/domain/pedagogy.js';
import { editableModule } from '../../src/lib/teaching/types.js';

const test = base.extend<{ runtime: void }>({
	runtime: [
		async ({ context, app }, use) => {
			// Keep the server alive until runtime assertions finish.
			const errors: string[] = [];
			const observe = (page: Page) => {
				page.on('pageerror', (error) => errors.push(error.message));
				page.on('console', (message) => {
					if (message.type() === 'error') errors.push(message.text());
				});
			};
			context.pages().forEach(observe);
			context.on('page', observe);
			context.on('response', (response) => {
				if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`);
			});
			context.on('requestfailed', (request) => {
				errors.push(`${request.failure()?.errorText} ${request.url()}`);
			});
			try {
				await use();
			} finally {
				expect(errors, `No JavaScript, console, HTTP or network errors on ${app.origin}`).toEqual([]);
			}
		},
		{ auto: true }
	]
});

// Independent expectations: do not derive the section contract from the renderer under test.
const sections = [
	{ id: 'supports', label: 'Supports du cours' },
	{ id: 'dossiers', label: 'Dossiers et remises' },
	{ id: 'ressources', label: 'Ressources complémentaires' }
] as const;
const [supportsSection, dossiersSection, resourcesSection] = sections;
type Section = (typeof sections)[number];
const longInstructions = (
	'Déposez le lien GitHub et la démonstration dans le devoir Teams. ' +
	'Vérifiez les droits de consultation, le README et les livrables avant la remise. '
)
	.repeat(18)
	.trim();
const submissionHeading = 'Échéance et calcul';
const deadlines = [
	{
		label: 'Projet · remise finale',
		kind: 'project',
		dueAt: '2026-10-27T22:59:00.000Z',
		submissionInstructions: `## ${submissionHeading}\n\n${longInstructions}`
	},
	{
		label: 'Avant le changement d’heure',
		kind: 'other',
		dueAt: '2026-10-25T00:30:00.000Z',
		submissionInstructions: ''
	},
	{
		label: 'Après le changement d’heure',
		kind: 'quiz',
		dueAt: '2026-10-25T01:30:00.000Z',
		submissionInstructions: 'Remettez uniquement le lien de la démonstration.'
	},
	{
		label: 'Autre travail au même instant',
		kind: 'quiz',
		dueAt: '2026-10-25T01:30:00.000Z',
		submissionInstructions: 'Pour ce travail distinct, remettez le compte rendu dans Teams.'
	}
] as const;
const navigationName = 'Sections de l’aperçu';

async function enrichSavedDraft(
	page: Page,
	app: BrowserFixture,
	instructions = 'Consigne publique du module · 013',
	additionalExercises: StudentContent['exercises'] = [],
	criterionDescription = 'Parcours au clavier et contenu lisible.'
) {
	const endpoint = `${app.origin}/api/teaching/modules/${app.ids.publicationModule}`;
	const read = await page.request.get(endpoint);
	expect(read.status()).toBe(200);
	const saved = moduleDetailSchema.parse(await read.json());
	const draft = editableModule(saved);
	draft.objectives = ['Expliquer ses choix et vérifier le parcours au clavier.'];
	draft.sourcePath = '/fictional/PRIVATE_SOURCE_PATH_013';
	draft.preparation.sourceLinks = [{ label: 'PRIVATE_REFERENCE_013', url: 'https://example.test/private-013' }];
	draft.studentContent = {
		instructions,
		projectInstructions: 'Consigne publique du projet · 013',
		exercises: [
			{
				id: randomUUID(),
				title: 'Exercice libre · 013',
				instructions:
					'Construire une navigation accessible sans attendre une date de déverrouillage.\n\n## À réaliser\n\n1. Lire **le code**.\n2. Vérifier `name`.\n\n```svelte\n<script>\n  let name = $state("Ada");\n</script>\n```\n\nCompléter le composant.',
				solution:
					'Corrigé librement accessible · 013\n\n## Une solution\n\n- Préserver **le nom**.\n- Afficher la valeur.\n\n```bash\nname="Ada"\nprintf "%s\\n" "$name"\n```\n\nAfficher `name`.',
				code: 'const message = "Bonjour, 世界 👋";'
			},
			...additionalExercises
		]
	};
	const updated = await page.request.patch(endpoint, {
		headers: { Origin: app.origin },
		data: { ...draft, expectedRevision: saved.revision }
	});
	expect(updated.status()).toBe(200);
	const module = moduleDetailSchema.parse(await updated.json());
	const assessments = deadlines.map((deadline) => {
		const groupId = randomUUID();
		return {
			id: randomUUID(),
			title: deadline.label,
			kind: deadline.kind,
			purpose: 'graded' as const,
			groups: [{ id: groupId, title: 'Livrables' }],
			lines: [
				{
					id: randomUUID(),
					groupId,
					label: 'Qualité du livrable',
					description: criterionDescription,
					maxPoints: 20
				}
			]
		};
	});
	const context = module.contexts.find((context) => context.id === app.ids.publicationContext);
	if (!context) throw new Error('Missing fictional publication context.');
	const rubric = rubricUpdateSchema.parse({
		expectedRevision: module.revision,
		assessments,
		results: [
			{
				id: randomUUID(),
				title: 'Résultat fictif',
				rule: {
					kind: 'points_ratio',
					assessmentIds: assessments.map((assessment) => assessment.id)
				}
			}
		],
		contexts: [
			{
				id: context.id,
				expectedRevision: context.expectedRevision,
				deadlines: deadlines.map((deadline, index) => ({
					assessmentId: assessments[index].id,
					dueAt: deadline.dueAt,
					submissionInstructions: deadline.submissionInstructions
				}))
			}
		]
	});
	const replaced = await page.request.patch(endpoint + '/rubric', {
		headers: { Origin: app.origin },
		data: rubric
	});
	expect(replaced.status()).toBe(200);
	return assessments;
}

async function publish(page: Page, app: BrowserFixture, moduleId: string, contextId: string) {
	const response = page.waitForResponse(
		(response) =>
			response.url() === `${app.origin}/enseignant/modules/${moduleId}/publication?/decidePublication` &&
			response.request().method() === 'POST'
	);
	const button = page.getByRole('button', {
		name: /^(?:Activer le partage étudiant|Approuver les contenus et activer la diffusion)$/
	});
	await expect(button).toBeEnabled();
	await button.focus();
	await page.keyboard.press('Enter');
	const saved = await response;
	expect(saved.status()).toBe(200);
	const receipt = publicationReceiptSchema.parse(await readFormActionReceipt(saved));
	expect(receipt.contextId).toBe(contextId);
	await expect(page.locator('.publication-state')).toContainText('Chaque enregistrement actualise la page étudiante.');
	return receipt.publicPath;
}

async function reviewNavigation(page: Page, width: number, hasObjectives = true) {
	// Review decision controls are disabled until onMount; SSR links alone are not interactive readiness.
	const readyDecision = page
		.getByRole('button', {
			name: /^(?:Activer le partage étudiant|Approuver les contenus et activer la diffusion|Dépublier)$/
		})
		.and(page.locator(':enabled'))
		.first();
	await expect(readyDecision, 'The review is hydrated before activating its navigation').toBeEnabled();
	const trigger = page.getByRole('button', { name: /^Sections/ });
	const navigation = page.getByRole('navigation', { name: navigationName, exact: true });
	if (width < 1024) {
		await expect(trigger).toBeVisible();
		await expect(navigation).toHaveCount(0);
		await trigger.focus();
		await page.keyboard.press('Enter');
		const dialog = page.getByRole('dialog', { name: 'Choisir une section', exact: true });
		await expect(dialog).toBeVisible();
		await expect(page.locator('[data-sonner-toaster]')).toBeHidden();
		await expect(dialog.getByRole('navigation', { name: navigationName, exact: true })).toBeVisible();
		await expect(navigation).toHaveCount(1);
		await expect
			.poll(
				async () => {
					const bounds = await dialog.boundingBox();
					return bounds ? Math.abs(bounds.y + bounds.height - page.viewportSize()!.height) : Infinity;
				},
				{ message: 'The section Sheet is attached to the bottom of the viewport' }
			)
			.toBeLessThanOrEqual(1);
	} else {
		await expect(trigger).toHaveCount(0);
		await expect(page.getByRole('dialog', { name: 'Choisir une section', exact: true })).toHaveCount(0);
		await expect(navigation).toHaveCount(1);
		await expect(navigation).toBeVisible();
	}
	for (const section of sections)
		await expect(navigation.getByRole('link').filter({ hasText: section.label })).toHaveCount(1);
	await expect(navigation.getByRole('link').filter({ hasText: 'Objectifs du cours' })).toHaveCount(
		hasObjectives ? 1 : 0
	);
	await expect(navigation.getByRole('link')).toHaveCount(sections.length + Number(hasObjectives));
	await expect(navigation.locator('[aria-current="location"]')).toHaveCount(1);
	return navigation;
}

async function selectReview(page: Page, contextId: string, section: Section, width: number, hasObjectives = true) {
	const navigation = await reviewNavigation(page, width, hasObjectives);
	const link = navigation.getByRole('link').filter({ hasText: section.label });
	await expect(link).toHaveAttribute('href', `#review-${contextId}-${section.id}`);
	await link.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Choisir une section', exact: true })).toHaveCount(0);
	const target = page.locator(`#review-${contextId}-${section.id}`);
	await expect(target).toBeVisible();
	await expect(target).toHaveAttribute('tabindex', '-1');
	await expect(target).toBeFocused();
	await expect(target.getByRole('heading', { name: section.label, exact: true })).toBeVisible();
	await expect(page.locator('.preview-content .course-section')).toHaveCount(1);
	const preview = page.locator('.preview-content');
	await expect(preview.getByRole('tablist')).toHaveCount(0);
	await expect(preview.getByRole('tab')).toHaveCount(0);
	await expect(preview.getByRole('tabpanel')).toHaveCount(0);
	if (width >= 1024) await expect(link).toHaveAttribute('aria-current', 'location');
	return target;
}

async function selectPublic(page: Page, contextId: string, section: Section, hasObjectives = true) {
	if (page.viewportSize()!.width < 1024) {
		const trigger = page.getByRole('button', { name: /^Changer de rubrique :/ });
		const dialog = page.getByRole('dialog', { name: 'Contenu du cours', exact: true });
		await expect(async () => {
			await trigger.click();
			await expect(dialog).toBeVisible({ timeout: 1000 });
		}).toPass();
		const navigation = dialog.getByRole('navigation', { name: 'Rubriques du cours', exact: true });
		for (const required of sections)
			await expect(navigation.getByRole('button', { name: required.label, exact: true })).toHaveCount(1);
		await expect(navigation.getByRole('button', { name: 'Quiz', exact: true })).toHaveCount(1);
		await expect(navigation.getByRole('button', { name: 'Objectifs du cours', exact: true })).toHaveCount(
			hasObjectives ? 1 : 0
		);
		await expect(navigation.getByRole('button')).toHaveCount(sections.length + 1 + Number(hasObjectives));
		await navigation.getByRole('button', { name: section.label, exact: true }).focus();
		await page.keyboard.press('Enter');
		await expect(dialog).toHaveCount(0);
		const target = page.locator(`#cours-${contextId}-${section.id}`);
		await expect(target).toBeFocused();
		await expect(target.getByRole('heading', { name: section.label, exact: true })).toBeInViewport();
		await expect(trigger).toHaveText(section.label);
		await expect(page.locator('.course-section:visible')).toHaveCount(1);
		await expect(page.getByRole('tablist')).toHaveCount(0);
		return target;
	}
	const tabs = page.getByRole('tablist', { name: 'Contenu du cours', exact: true });
	for (const required of sections)
		await expect(tabs.getByRole('tab', { name: required.label, exact: true })).toHaveCount(1);
	await expect(tabs.getByRole('tab', { name: 'Quiz', exact: true })).toHaveCount(1);
	await expect(tabs.getByRole('tab', { name: 'Objectifs du cours', exact: true })).toHaveCount(hasObjectives ? 1 : 0);
	await expect(tabs.getByRole('tab')).toHaveCount(sections.length + 1 + Number(hasObjectives));
	const tab = tabs.getByRole('tab', { name: section.label, exact: true });
	const readAria = () =>
		page.locator('[role="tab"], [role="tabpanel"]').evaluateAll((nodes) =>
			nodes.map((node) => ({
				role: node.getAttribute('role'),
				id: node.getAttribute('id'),
				value: node.getAttribute('data-value'),
				controls: node.getAttribute('aria-controls'),
				labelledBy: node.getAttribute('aria-labelledby'),
				selected: node.getAttribute('aria-selected'),
				hidden: node.hasAttribute('hidden')
			}))
		);
	const before = await readAria();
	try {
		// Bits UI 2.19.5 registers both ARIA identities in runed.watch post-render effects.
		// The initially selected SSR tab alone does not prove that hydration has completed.
		await expect(tab).toHaveAttribute('id', /^\S+$/);
		await expect(tab).toHaveAttribute('aria-controls', /^\S+$/);
		const tabId = await tab.getAttribute('id');
		if (!tabId?.trim()) throw new Error('The hydrated public tab has no nonempty ID.');
		await tab.focus();
		await page.keyboard.press('Enter');
		await expect(tab).toHaveAttribute('aria-selected', 'true');
		await expect(tab).toBeFocused();
		const panel = page.getByRole('tabpanel');
		await expect(panel).toHaveCount(1);
		await expect(panel).toHaveAttribute('id', /^\S+$/);
		const panelId = await panel.getAttribute('id');
		if (!panelId?.trim()) throw new Error('The selected public panel has no nonempty ID.');
		await expect(tab).toHaveAttribute('aria-controls', panelId);
		await expect(panel).toHaveAttribute('aria-labelledby', tabId);
		await expect(panel).toHaveAccessibleName(section.label);
		const target = panel.locator(`#cours-${contextId}-${section.id}`);
		await expect(target).toBeVisible();
		await expect(panel.getByRole('region', { name: section.label, exact: true })).toBeVisible();
		// Bits UI retains inactive contents with hidden; only one pedagogical section is visible.
		await expect(page.locator('.course-section:visible')).toHaveCount(1);
		return target;
	} finally {
		await test.info().attach(`public-tabs-aria-${section.id}`, {
			body: JSON.stringify({ section: section.id, before, after: await readAria() }, null, 2),
			contentType: 'application/json'
		});
	}
}

async function pedagogicalContent(section: Locator) {
	return section.evaluate((node) => {
		const text = (value: string | null) => (value ?? '').replace(/\s+/g, ' ').trim();
		const destination = (link: HTMLAnchorElement) => {
			if (link.origin !== window.location.origin) return link.getAttribute('href');
			const url = new URL(link.href);
			const tab = url.searchParams.get('tab') ?? url.hash.match(/^#review-[0-9a-f-]{36}-(\w+)$/)?.[1];
			if (!tab) return link.getAttribute('href');
			url.searchParams.set('tab', tab);
			url.searchParams.delete('contexte');
			url.searchParams.sort();
			return url.search;
		};
		return {
			text: text(node.textContent),
			links: [...node.querySelectorAll('a')].map((link) => ({
				text: text(link.textContent),
				href: destination(link),
				target: link.getAttribute('target'),
				rel: link.getAttribute('rel')
			})),
			times: [...node.querySelectorAll('time')].map((time) => ({
				text: text(time.textContent),
				datetime: time.getAttribute('datetime')
			}))
		};
	});
}

const verifyCodeCopy = async (region: Locator, expected: string, exerciseFailure = false) => {
	const page = region.page();
	const block = region.locator('..');
	const copy = block.getByRole('button', { name: /^(Copier le code|Code copié)$/ });
	await expect(copy).toBeVisible();
	await expect(copy).toHaveText('');
	const bounds = await copy.boundingBox();
	expect(bounds).not.toBeNull();
	// Device emulation can return 43.99998 for a 44 CSS pixel target.
	expect(Number(bounds!.width.toFixed(3))).toBeGreaterThanOrEqual(44);
	expect(Number(bounds!.height.toFixed(3))).toBeGreaterThanOrEqual(44);
	if (exerciseFailure) {
		await page.evaluate(() => {
			Object.defineProperty(navigator, 'clipboard', {
				configurable: true,
				value: {
					writeText: async () => {
						throw new Error('Clipboard refused');
					}
				}
			});
		});
		await copy.click();
		await expect(block.getByRole('alert')).toContainText('Copie impossible');
		await expect(region).toBeFocused();
		expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(expected);
		await block.screenshot({ path: test.info().outputPath('code-copy-failure.png') });
	}
	await page.evaluate(() => {
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: {
				writeText: async (value: string) => {
					document.body.dataset.copiedCode = value;
				}
			}
		});
	});
	await copy.focus();
	await page.keyboard.press('Enter');
	await expect.poll(() => page.evaluate(() => document.body.dataset.copiedCode)).toBe(expected);
	await expect(block.getByRole('status')).toHaveText('Code copié');
	await expect(copy).toBeFocused();
	await expect(copy).toHaveAccessibleName('Copier le code');
	await expect(block.getByRole('status')).toBeEmpty();
};

test('shared content cards preserve preview boundaries, keyboard focus and deliberate correction access @mobile', async ({
	app,
	page,
	context
}, info) => {
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 844 });
	await activate(page, app);
	await enrichSavedDraft(page, app);
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?contexte=${app.ids.publicationContext}`
	);
	const preview = page.getByRole('region', {
		name: 'Aperçu privé du contenu étudiant',
		exact: true
	});
	await expect(preview.getByRole('link', { name: 'Retour à la classe', exact: true })).toHaveCount(0);
	const publicPath = await publish(page, app, app.ids.publicationModule, app.ids.publicationContext);
	const publicPage = await context.newPage();
	try {
		if (info.project.name === 'mobile') await publicPage.setViewportSize({ width: 320, height: 844 });
		await publicPage.goto(app.origin + publicPath);
		const panels = [
			await selectReview(page, app.ids.publicationContext, supportsSection, page.viewportSize()!.width),
			await selectPublic(publicPage, app.ids.publicationContext, supportsSection)
		];
		for (const panel of panels) {
			const card = panel.getByRole('link', { name: /Exercice libre · 013/ });
			await expect(card).toHaveAccessibleName('Exercice libre · 013');
			await card.focus();
			await panel.page().keyboard.press('Enter');
			const supportDialog = panel.page().getByRole('dialog', { name: 'Exercice libre · 013', exact: true });
			await expect(supportDialog.getByRole('heading', { name: 'Exercice libre · 013', exact: true })).toBeFocused();
			const statement = panel.getByRole('tab', { name: 'Énoncé', exact: true });
			const solution = panel.getByRole('tab', { name: 'Corrigé', exact: true });
			const [statementBox, solutionBox] = await supportDialog
				.getByRole('tab', { name: /^(Énoncé|Corrigé)$/ })
				.evaluateAll((tabs) =>
					tabs.map((tab) => {
						const { left, right, y } = tab.getBoundingClientRect();
						return { left, right, y };
					})
				);
			expect(Math.abs(statementBox.y - solutionBox.y), 'Exercise tabs stay on one horizontal line').toBeLessThan(1);
			expect(solutionBox.left).toBeGreaterThanOrEqual(statementBox.right);
			await expect(panel.getByRole('heading', { name: 'À réaliser', exact: true })).toBeVisible();
			await expect(panel.locator('ol > li')).toHaveText(['Lire le code.', 'Vérifier name.']);
			await expect(panel.locator('ol strong')).toHaveText('le code');
			await expect(panel.getByRole('region', { name: 'Exemple de code', exact: true }).locator('code')).toHaveText(
				'<script>\n  let name = $state("Ada");\n</script>'
			);
			await verifyCodeCopy(
				panel.getByRole('region', { name: 'Exemple de code', exact: true }),
				'<script>\n  let name = $state("Ada");\n</script>',
				true
			);
			for (const theme of ['light', 'dark'] as const) {
				await panel.page().emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
				await supportDialog.screenshot({
					path: info.outputPath(`exercise-statement-${panel === panels[0] ? 'preview' : 'public'}-${theme}.png`)
				});
			}
			await statement.focus();
			await panel.page().keyboard.press('ArrowRight');
			await expect(solution).toBeFocused();
			await expect(statement).toHaveAttribute('aria-selected', 'true');
			await expect(panel.getByText('Corrigé librement accessible · 013', { exact: true })).toBeHidden();
			await panel.page().keyboard.press('Enter');
			const confirmation = panel.page().getByRole('alertdialog', { name: 'Voir le corrigé ?' });
			await expect(confirmation).toBeVisible();
			const confirm = confirmation.getByRole('button', { name: 'Voir le corrigé', exact: true });
			await expect(confirm).not.toHaveClass(/bg-destructive/);
			await confirmation.getByRole('button', { name: 'Retour', exact: true }).click();
			await expect(panel.getByText('Corrigé librement accessible · 013', { exact: true })).toBeHidden();
			await solution.click();
			await confirm.click();
			await expect(panel.getByText('Corrigé librement accessible · 013', { exact: true })).toBeVisible();
			await expect(panel.getByRole('heading', { name: 'Une solution', exact: true })).toBeVisible();
			await expect(panel.getByRole('tabpanel', { name: 'Corrigé', exact: true }).locator('ul > li')).toHaveText([
				'Préserver le nom.',
				'Afficher la valeur.'
			]);
			await expect(panel.getByRole('region', { name: 'Exemple de code', exact: true }).locator('code')).toHaveText(
				'name="Ada"\nprintf "%s\\n" "$name"'
			);
			expect(await panel.page().evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
			const complementaryCode = panel.getByRole('region', {
				name: 'Code de l’exercice · Exercice libre · 013',
				exact: true
			});
			await verifyCodeCopy(
				panel.getByRole('region', { name: 'Exemple de code', exact: true }),
				'name="Ada"\nprintf "%s\\n" "$name"'
			);
			await verifyCodeCopy(complementaryCode, 'const message = "Bonjour, 世界 👋";');
			await complementaryCode.focus();
			await expect(complementaryCode).toBeFocused();
			await expect(complementaryCode).toHaveCSS('white-space', 'pre');
			for (const theme of ['light', 'dark'] as const) {
				await panel.page().emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
				await supportDialog.screenshot({
					path: info.outputPath(`exercise-solution-${panel === panels[0] ? 'preview' : 'public'}-${theme}.png`)
				});
			}
			await panel.getByRole('link', { name: 'Retour aux supports', exact: true }).click();
			await expect(card).toBeFocused();
			await expect(panel.locator('button button, a button, button a, a a')).toHaveCount(0);
		}
		await expect(publicPage.getByRole('link', { name: 'Retour à la classe', exact: true })).toBeVisible();
		if (info.project.name === 'mobile') {
			await expect(publicPage.getByRole('link', { name: 'Voir les modalités de remise', exact: true })).toBeVisible();
		}
		await publicPage.evaluate(() => {
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
			window.scrollTo({ top: 0, behavior: 'instant' });
		});
		for (const theme of ['light', 'dark'] as const) {
			await publicPage.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
			await publicPage.screenshot({
				path: info.outputPath(`content-cards-${theme}.png`),
				fullPage: true
			});
		}
	} finally {
		await publicPage.close();
	}
});

test('course Markdown and optional corrections work identically in the preview and the public course @mobile', async ({
	app,
	page,
	context
}, info) => {
	const href = 'https://example.org/trame';
	const text = [
		'## Données du projet',
		'',
		'Consulter [la trame](' + href + ') avant le **23 janvier**. <support fictif>',
		'',
		'| Activité | Charge | Responsable | Début | Fin | Contrôle | État | Décision |',
		'| --- | --- | --- | --- | --- | --- | --- | --- |',
		'| Préparer | 2 h | Équipe | Mardi | Jeudi | Relecture | En cours | À valider |'
	].join('\n');
	await activate(page, app);
	await enrichSavedDraft(page, app, text, [
		{ id: randomUUID(), title: 'Données seules', instructions: text, solution: '  ', code: '\n' },
		{
			id: randomUUID(),
			title: 'Solution expliquée',
			instructions: 'Comparez les résultats.',
			solution: text,
			code: ''
		},
		{ id: randomUUID(), title: 'Code seul', instructions: 'Suivez le calcul.', solution: '', code: '2 + 2' }
	]);
	const contextId = app.ids.publicationContext;
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?contexte=${contextId}`);
	const publicPath = await publish(page, app, app.ids.publicationModule, contextId);
	const publicPage = await context.newPage();
	try {
		await publicPage.goto(app.origin + publicPath);
		const assertMarkdown = async (panel: Locator) => {
			await expect(panel.getByRole('heading', { name: 'Données du projet', exact: true })).toBeVisible();
			await expect(panel.getByText('23 janvier', { exact: true })).toHaveJSProperty('tagName', 'STRONG');
			await expect(panel.getByText('<support fictif>', { exact: false })).toBeVisible();
			const link = panel.getByRole('link', { name: 'la trame · lien externe, nouvel onglet', exact: true });
			await expect(link).toHaveAttribute('href', href);
			await expect(link).toHaveAttribute('target', '_blank');
			const table = panel.getByRole('table');
			await expect(table.getByRole('columnheader', { name: 'Charge' })).toHaveAttribute('scope', 'col');
			await expect(table.getByRole('cell', { name: '2 h', exact: true })).toBeVisible();
			if (info.project.name === 'mobile') {
				const scroll = panel.getByRole('region', { name: /Défilement horizontal du tableau/ });
				await expect(scroll).toBeVisible();
				await scroll.focus();
				await panel.page().keyboard.press('ArrowRight');
				await expect.poll(() => scroll.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
				expect(await panel.page().evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
			}
		};
		for (const current of [page, publicPage]) {
			if (info.project.name === 'mobile') await current.setViewportSize({ width: 320, height: 844 });
			const selectSection = (section: Section) =>
				current === page
					? selectReview(page, contextId, section, page.viewportSize()!.width)
					: selectPublic(publicPage, contextId, section);
			await assertMarkdown(await selectSection(dossiersSection));
			const supports = await selectSection(supportsSection);
			await supports.getByRole('link', { name: /Données seules/ }).click();
			await assertMarkdown(supports);
			await expect(supports.getByRole('tab', { name: 'Corrigé', exact: true })).toHaveCount(0);
			await supports.getByRole('link', { name: 'Retour aux supports' }).click();
			for (const name of ['Solution expliquée', 'Code seul']) {
				await supports.getByRole('link', { name: new RegExp(name) }).click();
				const correction = supports.getByRole('tab', { name: 'Corrigé', exact: true });
				await correction.focus();
				await current.keyboard.press('Enter');
				await current.getByRole('alertdialog').getByRole('button', { name: 'Voir le corrigé' }).click();
				if (name === 'Code seul') {
					await expect(supports.getByRole('region', { name: 'Code de l’exercice · Code seul' })).toHaveText('2 + 2');
				} else {
					await assertMarkdown(supports);
				}
				await supports.getByRole('link', { name: 'Retour aux supports' }).click();
			}
		}
	} finally {
		await publicPage.close();
	}
});

test('course code tabs show language views or whole files and copy the selected source', async ({
	app,
	page,
	context
}) => {
	const fence = (info: string, code: string) => ['```' + info, code, '```'].join('\n');
	const html =
		'<html><head><style>p { color: red; }</style></head>\n<body><p>Ada</p><script>console.log("Ada");</script></body></html>';
	const svelte = '<script lang="ts">let name = $state("Ada");</script>\n<p>{name}</p>';
	const route = 'export const prerender = true;';
	const path = 'src/lib/a-deliberately-long-configuration-folder/configuration-with-a-deliberately-long-name.ts';
	const statement = [
		fence('html', html),
		'## Fichiers du projet',
		fence('svelte src/routes/+page.svelte', svelte),
		fence('ts src/routes/+page.ts', route),
		fence('ts ' + path, 'export const limit = 3;')
	].join('\n\n');
	await activate(page, app);
	await enrichSavedDraft(page, app, undefined, [
		{ id: randomUUID(), title: 'Fichiers de départ', instructions: statement, solution: '', code: '' }
	]);
	const contextId = app.ids.publicationContext;
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?contexte=${contextId}`);
	const publicPath = await publish(page, app, app.ids.publicationModule, contextId);
	const publicPage = await context.newPage();
	try {
		await publicPage.goto(app.origin + publicPath);
		for (const current of [page, publicPage]) {
			const panel =
				current === page
					? await selectReview(page, contextId, supportsSection, page.viewportSize()!.width)
					: await selectPublic(publicPage, contextId, supportsSection);
			await panel.getByRole('link', { name: 'Fichiers de départ' }).click();
			const views = panel.getByRole('tablist', { name: 'Vues du code' });
			await expect(views.getByRole('tab')).toHaveText(['HTML', 'CSS', 'JavaScript', 'Fichier complet']);
			const htmlTab = views.getByRole('tab', { name: 'HTML', exact: true });
			const cssTab = views.getByRole('tab', { name: 'CSS', exact: true });
			await htmlTab.focus();
			await current.keyboard.press('ArrowRight');
			await expect(cssTab).toBeFocused();
			await expect(htmlTab).toHaveAttribute('aria-selected', 'true');
			await current.keyboard.press('Enter');
			await expect(panel.getByRole('tabpanel', { name: 'CSS' }).locator('code')).toHaveText('p { color: red; }');
			await views.getByRole('tab', { name: 'Fichier complet' }).click();
			const wholeFile = panel.getByRole('tabpanel', { name: 'Fichier complet' });
			await expect(wholeFile.locator('code')).toHaveText(html);
			await current.evaluate(() => {
				Object.defineProperty(navigator, 'clipboard', {
					configurable: true,
					value: {
						writeText: async (value: string) => {
							document.body.dataset.copiedCode = value;
						}
					}
				});
			});
			await wholeFile.getByRole('button', { name: 'Copier le fichier complet' }).click();
			await expect.poll(() => current.evaluate(() => document.body.dataset.copiedCode)).toBe(html);

			const files = panel.getByRole('tablist', { name: 'Fichiers de code' });
			await expect(files.getByRole('tab')).toHaveText(['src/routes/+page.svelte', 'src/routes/+page.ts', path]);
			await expect(panel.getByRole('tabpanel', { name: 'src/routes/+page.svelte' }).locator('code')).toHaveText(svelte);
			await files.getByRole('tab', { name: 'src/routes/+page.ts', exact: true }).click();
			const routeFile = panel.getByRole('tabpanel', { name: 'src/routes/+page.ts' });
			await expect(routeFile.locator('code')).toHaveText(route);
			await routeFile.getByRole('button', { name: 'Copier le code' }).click();
			await expect.poll(() => current.evaluate(() => document.body.dataset.copiedCode)).toBe(route);
			expect(await current.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		}
	} finally {
		await publicPage.close();
	}
});

for (const removed of ['grouped resource', 'linked dossier'] as const) {
	test(`a teacher can save after removing a ${removed}`, async ({ app, page }) => {
		await activate(page, app);
		const [assessment] = await enrichSavedDraft(page, app);
		const endpoint = `${app.origin}/api/teaching/modules/${app.ids.publicationModule}`;
		const module = moduleDetailSchema.parse(await (await page.request.get(endpoint)).json());
		const draft = editableModule(module);
		const resourceId = randomUUID();
		const retainedResourceId = randomUUID();
		const documentId = randomUUID();
		const resourceIds = [resourceId, retainedResourceId];
		const resourceGroup = { id: 'workshop-files', label: 'Fichiers de l’atelier', resourceIds };
		const dossier = { assessmentId: assessment.id, instructions: 'Préparer le dossier.', resourceIds };
		const reference = { label: 'Lire la référence', target: { kind: 'reference', documentId } } as const;
		const dossierLink = {
			label: 'Lire le dossier',
			target: { kind: 'dossier', assessmentId: assessment.id, section: 'consignes' }
		} as const;
		const [workshop, ...otherWorkshops] = module.studentContent.exercises;
		draft.resources.push(
			{ id: resourceId, label: 'Fiche à retirer', kind: 'resource', url: 'https://example.com/remove' },
			{ id: retainedResourceId, label: 'Fiche à conserver', kind: 'resource', url: 'https://example.com/keep' }
		);
		draft.studentContent = {
			...module.studentContent,
			resourceGroups: [resourceGroup],
			dossiers: [dossier],
			exercises: [{ ...workshop, resourceIds, links: [dossierLink, reference] }, ...otherWorkshops],
			referenceDocuments: [
				{
					id: documentId,
					title: 'Référence de l’atelier',
					semester: 'S1',
					status: 'published',
					sections: [{ id: 'opening', markdown: '## Préparation' }]
				}
			]
		};
		const seeded = await page.request.patch(endpoint, {
			headers: { Origin: app.origin },
			data: { ...draft, expectedRevision: module.revision }
		});
		expect(seeded.status()).toBe(200);

		await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}?section=resources`);
		const removeResource = removed === 'grouped resource';
		const remove = page.getByRole('button', {
			name: removeResource ? 'Retirer Fiche à retirer' : 'Retirer la fiche du dossier',
			exact: true
		});
		await expect(remove).toBeVisible();
		const dialog = page.getByRole('alertdialog');
		await expect(async () => {
			if (!(await dialog.isVisible())) await remove.click();
			await expect(dialog).toBeVisible({ timeout: 1000 });
		}).toPass({ timeout: 20000 });
		await expect(dialog).toContainText(removeResource ? 'groupes de ressources' : 'L’évaluation sera conservée');
		await page.keyboard.press('Escape');
		await expect(remove).toBeFocused();
		await remove.press('Enter');
		await dialog.getByRole('button', { name: 'Retirer du cours' }).click();
		await expect(remove).toHaveCount(0);
		await expect(page.locator(removeResource ? '#add-resource' : '#course-dossiers')).toBeFocused();
		await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
		await expect(page.locator('.editor-save-bar [role="status"]')).toHaveText(
			'Toutes les modifications sont enregistrées.'
		);

		const saved = moduleDetailSchema.parse(await (await page.request.get(endpoint)).json());
		const expectedResourceIds = removeResource ? [retainedResourceId] : resourceIds;
		expect(saved.resources.map(({ id }) => id)).toContain(retainedResourceId);
		expect(saved.resources.some(({ id }) => id === resourceId)).toBe(!removeResource);
		expect(saved.studentContent.resourceGroups).toEqual([{ ...resourceGroup, resourceIds: expectedResourceIds }]);
		expect(saved.studentContent.dossiers).toMatchObject(
			removeResource ? [{ ...dossier, resourceIds: expectedResourceIds }] : []
		);
		expect(saved.studentContent.exercises.find(({ id }) => id === workshop.id)).toMatchObject({
			title: workshop.title,
			resourceIds: expectedResourceIds,
			links: removeResource ? [dossierLink, reference] : [reference]
		});
	});
}

test('reference document sections wrap long text and preserve the exact Markdown', async ({ app, page }) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}?section=resources&contenu=documents`);
	const title = page.getByLabel('Titre du document', { exact: true }).last();
	const addDocument = page.getByRole('button', { name: 'Ajouter un document de référence' });
	await addDocument.click();
	await expect(title).toBeFocused();
	const cancel = page.getByRole('button', { name: 'Annuler l’ajout du document' });
	await cancel.click();
	await expect(addDocument).toBeFocused();
	await expect(title).toHaveCount(0);
	await addDocument.press('Enter');
	await title.fill('Support fictif');
	await expect(cancel).toHaveCount(0);
	const section = page
		.getByRole('group', { name: 'Support fictif', exact: true })
		.getByLabel('Section 1', { exact: true });
	const markdown = '## Référence\n\n[Support](https://example.test/support/'.padEnd(462, 'W') + ')';
	for (const text of ['W'.repeat(200), 'W'.repeat(2000), markdown]) {
		await section.fill(text);
		for (const width of [320, 390, 768, 1440]) {
			await page.setViewportSize({ width, height: 844 });
			await expect(section).toHaveValue(text);
			expect(await section.evaluate((field) => field.scrollWidth - field.clientWidth)).toBe(0);
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
		}
	}
	await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
	await page.reload();
	await expect(section).toHaveValue(markdown);
	await page.getByRole('button', { name: 'Ajouter une section', exact: true }).click();
	await expect(page.getByLabel('Section 2', { exact: true })).toBeFocused();
});

test('a teacher links a dossier and a workshop to their files and the published views preserve the choices', async ({
	app,
	page,
	context
}, info) => {
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 375, height: 812 });
	page.setDefaultTimeout(20000);
	await activate(page, app);
	const assessments = await enrichSavedDraft(page, app, undefined, [
		{
			id: randomUUID(),
			title: 'Lire un tableau',
			instructions: 'Lire le tableau.',
			solution: '',
			code: ''
		}
	]);
	const contextId = app.ids.publicationContext;
	const modulePath = `${app.origin}/enseignant/modules/${app.ids.publicationModule}`;
	await page.goto(modulePath + '?section=resources');
	const assessmentChoice = page.getByLabel('Évaluation du dossier', { exact: true });
	await expect(assessmentChoice).toBeEnabled();
	await assessmentChoice.selectOption(assessments[0].id);
	await expect(page.getByRole('button', { name: 'Ajouter le dossier', exact: true })).toBeEnabled();
	await page.getByRole('button', { name: 'Ajouter le dossier', exact: true }).click();
	await expect(page.getByLabel(/^Consignes du dossier/)).toBeFocused();
	await page.getByLabel(/^Consignes du dossier/).fill('## Pièces à remettre\n\nDéposez le **document final**.');
	const dossier = page.getByRole('group', { name: assessments[0].title, exact: true });
	await dossier.getByRole('checkbox', { name: 'Consigne du projet · démo' }).check();
	const first = page.getByRole('group', { name: 'Exercice non noté 1', exact: true });
	await first.getByLabel('Semestre de l’atelier').selectOption('S2');
	await first.getByLabel('Séance de l’atelier').selectOption({ index: 1 });
	await first.getByRole('checkbox', { name: 'Consigne du projet · démo' }).check();
	await page
		.getByRole('group', { name: 'Exercice non noté 2', exact: true })
		.getByLabel('Semestre de l’atelier')
		.selectOption('S1');
	const save = page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first();
	const saved = page.waitForResponse(
		(response) => response.url() === modulePath + '?/saveModule' && response.request().method() === 'POST'
	);
	await save.click();
	expect((await saved).status()).toBe(200);
	await expect(page.locator('.editor-save-bar [role="status"]')).toHaveText(
		'Toutes les modifications sont enregistrées.'
	);
	const projectDate = new Date('2026-10-26T12:00:00Z');
	await page.clock.setFixedTime(projectDate);
	await page.goto(modulePath + '/publication?contexte=' + contextId);
	const width = page.viewportSize()!.width;
	const navigation = await reviewNavigation(page, width);
	await expect(navigation.getByRole('link', { name: /Ressources complémentaires/ })).toContainText('Modifié');
	if (width < 1024) await page.keyboard.press('Escape');
	const publicPath = await publish(page, app, app.ids.publicationModule, contextId);
	const student = await context.newPage();
	student.setDefaultTimeout(20000);
	try {
		if (info.project.name === 'mobile') await student.setViewportSize({ width: 375, height: 812 });
		await student.clock.setFixedTime(projectDate);
		await student.goto(app.origin + publicPath);
		for (const reader of [page, student]) {
			const select = (section: Section) =>
				reader === page
					? selectReview(page, contextId, section, page.viewportSize()!.width)
					: selectPublic(student, contextId, section);
			const assignments = await select(dossiersSection);
			const card = assignments.getByRole('link', { name: /^Ouvrir le dossier/ });
			const cardTime = assignments.locator(`time[datetime="${deadlines[0].dueAt}"]`);
			await expect(cardTime).toBeVisible();
			const dossierDate = await cardTime.innerText();
			const otherDeadlines = assignments.locator('.deadlines');
			await expect(otherDeadlines.getByRole('heading', { name: 'Autres échéances' })).toBeVisible();
			await expect(otherDeadlines.getByRole('article')).toHaveCount(deadlines.length - 1);
			await expect(otherDeadlines.locator(`time[datetime="${deadlines[0].dueAt}"]`)).toHaveCount(0);
			await card.focus();
			await reader.keyboard.press('Enter');
			await expect(assignments.getByRole('heading', { name: assessments[0].title, exact: true })).toBeFocused();
			await expect(assignments.getByRole('heading', { name: 'Pièces à remettre' })).toBeVisible();
			await expect(assignments.getByText('document final', { exact: true })).toHaveJSProperty('tagName', 'STRONG');
			const shortcuts = assignments.getByRole('navigation', { name: 'Dans ce dossier' });
			await expect(shortcuts.getByRole('link')).toHaveText(['Sujet', 'À rendre et notation', 'Remise']);
			await shortcuts.getByRole('link', { name: 'Remise', exact: true }).click();
			const submissionTitle = assignments.getByRole('heading', { name: 'Remise', exact: true });
			await expect(submissionTitle).toBeFocused();
			await expect(submissionTitle).toBeInViewport();
			const submission = submissionTitle.locator('..');
			await expect(submission.getByRole('heading', { name: submissionHeading, exact: true })).toBeVisible();
			await expect(submission.locator(`time[datetime="${deadlines[0].dueAt}"]`)).toHaveText(dossierDate);
			await expect(otherDeadlines).toHaveCount(0);

			await shortcuts.getByRole('link', { name: 'À rendre et notation', exact: true }).click();
			const gradingTitle = assignments.getByRole('heading', { name: 'À rendre et notation', exact: true });
			await expect(gradingTitle).toBeFocused();
			const grading = gradingTitle.locator('..');
			await expect(grading.getByText('1 critère · 20 points', { exact: true })).toBeVisible();
			const criteria = grading.locator('summary');
			await expect(criteria).toHaveAccessibleName('Voir les critères détaillés · Livrables');
			const criterion = grading.getByText('Qualité du livrable', { exact: true });
			await expect(criterion).toBeHidden();
			await criteria.focus();
			await reader.keyboard.press('Enter');
			await expect(criterion).toBeVisible();
			const files = assignments.getByRole('heading', { name: 'Fichiers du dossier', exact: true }).locator('..');
			await expect(files.getByRole('link', { name: /Consigne du projet · démo/ })).toBeVisible();
			await assignments.getByRole('link', { name: 'Retour aux dossiers' }).click();
			await expect(card).toBeFocused();
			await expect(cardTime).toHaveText(dossierDate);
			await expect(otherDeadlines.getByRole('article')).toHaveCount(deadlines.length - 1);
			await expect(submission).toHaveCount(0);

			const reminder = reader.getByRole('region', { name: 'Prochaine échéance', exact: true });
			await expect(reminder.locator('time')).toHaveAttribute('datetime', deadlines[0].dueAt);
			await reminder.getByRole('link', { name: 'Voir les modalités de remise', exact: true }).click();
			await expect(submissionTitle).toBeFocused();
			await expect(submission.locator(`time[datetime="${deadlines[0].dueAt}"]`)).toHaveText(dossierDate);
			await expect(reminder).toHaveCount(0);
			await reader.screenshot({
				path: info.outputPath(reader === page ? 'preview-dossier-remise.png' : 'public-dossier-remise.png')
			});
			const workshops = await select(supportsSection);
			await workshops.getByLabel('Afficher', { exact: true }).selectOption('S2');
			const exercise = workshops.getByRole('link', { name: 'Exercice libre · 013' });
			await expect(workshops.getByText('Lire un tableau', { exact: true })).toHaveCount(0);
			await exercise.click();
			await expect(workshops.getByRole('heading', { name: 'Ressources de l’atelier' })).toBeVisible();
			await expect(workshops.getByText('Consigne du projet · démo').first()).toBeVisible();
			await workshops.getByRole('link', { name: 'Retour aux supports' }).click();
			await expect(exercise).toBeFocused();
			const resources = await select(resourcesSection);
			await expect(resources.getByText('Consigne du projet · démo', { exact: true })).toHaveCount(1);
		}
		const publicAssignments = await selectPublic(student, contextId, dossiersSection);
		const dossierUrl = new URL(
			(await publicAssignments.getByRole('link', { name: /^Ouvrir le dossier/ }).getAttribute('href'))!,
			student.url()
		);
		expect(dossierUrl.searchParams.get('tab')).toBe(dossiersSection.id);
		expect(dossierUrl.searchParams.get('dossier')).toBeTruthy();
		for (const [tab, section, heading] of [
			['consignes', 'consignes', 'Sujet'],
			['consignes', 'bareme', 'À rendre et notation'],
			['remise', undefined, 'Remise']
		] as const) {
			dossierUrl.searchParams.set('tab', tab);
			if (section) dossierUrl.searchParams.set('section', section);
			else dossierUrl.searchParams.delete('section');
			await student.goto(dossierUrl.href);
			const target = publicAssignments.getByRole('heading', { name: heading, exact: true });
			await expect(target).toBeFocused();
			await expect(target).toBeInViewport();
		}
	} finally {
		await student.close();
	}
});

test('the removed lesson section stays absent from the preview and legacy public links', async ({
	app,
	page,
	context
}) => {
	await activate(page, app);
	const { publicationModule: moduleId, publicationContext: contextId } = app.ids;
	const endpoint = `${app.origin}/api/teaching/modules/${moduleId}`;
	const saved = moduleDetailSchema.parse(await (await page.request.get(endpoint)).json());
	const draft = editableModule(saved);
	const teachingContext = draft.contexts.find((entry) => entry.id === contextId);
	if (!teachingContext) throw new Error('Missing fictional publication context.');
	const lessonId = randomUUID();
	teachingContext.lessons.push({
		id: lessonId,
		title: 'Démonstrations de projet',
		startsAt: '2026-10-27T12:30:00Z',
		endsAt: '2026-10-27T15:30:00Z',
		recap: [
			'## Déroulement des passages',
			'',
			'| Passage | Horaire | Travail attendu | Durée |',
			'| --- | --- | --- | ---: |',
			'| Premier groupe | 13 h 30 | Présenter le parcours principal | 20 min |'
		].join('\n'),
		toDo: '- **Préparer** le lien du projet.\n- Vérifier les droits de consultation.'
	});
	const updated = await page.request.patch(endpoint, {
		headers: { Origin: app.origin },
		data: { ...draft, expectedRevision: saved.revision }
	});
	expect(updated.status()).toBe(200);
	const previewUrl = `${app.origin}/enseignant/modules/${moduleId}/publication?contexte=${contextId}`;
	await page.goto(previewUrl);
	const publicPath = await publish(page, app, moduleId, contextId);
	await page.goto(`${previewUrl}&seance=${lessonId}#review-${contextId}-suivi`);
	await expect(page.getByRole('heading', { name: 'Supports du cours', exact: true })).toBeVisible();
	await expect(page.getByText('Vu en cours / à faire', { exact: true })).toHaveCount(0);
	const student = await context.newPage();
	try {
		await student.goto(`${app.origin}${publicPath}?tab=suivi&seance=${lessonId}#deroulement-des-passages`);
		await expect(student.getByRole('heading', { name: 'Supports du cours', exact: true })).toBeVisible();
		await expect(student.getByText('Vu en cours / à faire', { exact: true })).toHaveCount(0);
		await expect(student.getByText('Présenter le parcours principal', { exact: true })).toHaveCount(0);
	} finally {
		await student.close();
	}
});

test('the support catalogue combines filters and restores the selected page and workshop focus @mobile', async ({
	app,
	page,
	context
}, info) => {
	await activate(page, app);
	const { publicationModule: moduleId, publicationContext: contextId } = app.ids;
	const endpoint = `${app.origin}/api/teaching/modules/${moduleId}`;
	const saved = moduleDetailSchema.parse(await (await page.request.get(endpoint)).json());
	const draft = editableModule(saved);
	const exercises: StudentContent['exercises'] = Array.from({ length: 59 }, (_, index) => ({
		id: randomUUID(),
		title: `A${String(index + 1).padStart(2, '0')} · Atelier de conception${index === 0 ? ' et de vérification du parcours d’inscription au clavier' : ''}`,
		semester: index < 29 ? 'S1' : 'S2',
		instructions: 'Décrire le parcours et les vérifications à faire.',
		solution: '',
		code: ''
	}));
	draft.studentContent = { instructions: '', projectInstructions: '', exercises };
	const lesson = draft.contexts.find((entry) => entry.id === contextId)?.lessons[0];
	if (!lesson) throw new Error('Missing fictional lesson.');
	lesson.title = 'Séance 1 · Équipe et besoins';
	lesson.exerciseIds = exercises.slice(0, 12).map((exercise) => exercise.id);
	const updated = await page.request.patch(endpoint, {
		headers: { Origin: app.origin },
		data: { ...draft, expectedRevision: saved.revision }
	});
	expect(updated.status()).toBe(200);
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 375, height: 812 });
	await page.goto(`${app.origin}/enseignant/modules/${moduleId}/publication?contexte=${contextId}`);
	const publicPath = await publish(page, app, moduleId, contextId);
	const student = await context.newPage();
	try {
		if (info.project.name === 'mobile') await student.setViewportSize({ width: 375, height: 812 });
		await student.goto(app.origin + publicPath);
		const panels = [
			await selectReview(page, contextId, supportsSection, page.viewportSize()!.width, false),
			await selectPublic(student, contextId, supportsSection, false)
		];
		for (const panel of panels) {
			const browserPage = panel.page();
			const list = panel.getByRole('list', { name: 'Ateliers disponibles' });
			const rows = list.getByRole('listitem');
			const documents = panel.getByRole('region', { name: 'Documents', exact: true });
			const search = panel.getByRole('searchbox', { name: 'Rechercher un support' });
			const scope = panel.getByLabel('Afficher', { exact: true });
			const range = panel.getByRole('status', { name: 'Résultats des ateliers', exact: true });
			const previous = panel.getByRole('button', { name: 'Précédent', exact: true });
			const next = panel.getByRole('button', { name: 'Suivant', exact: true });
			await expect(rows).toHaveCount(6);
			const slides = documents.getByRole('link', { name: /^Diaporama du module/ });
			await expect(list.getByRole('link', { name: /^Diaporama du module/ })).toHaveCount(0);
			await expect(slides).toHaveAttribute('href', 'https://example.test/course-version-2.pdf');
			await expect(slides).toHaveAttribute('target', '_blank');
			await expect(rows.first().locator('time')).toHaveAttribute('datetime', /2026-10-12T07:00:00/);
			await expect(rows.first()).toContainText(lesson.title);
			await expect(previous).toBeDisabled();
			await expect(range).toHaveText('1–6 sur 59');
			expect(await rows.first().evaluate((row) => row.getBoundingClientRect().height)).toBeGreaterThanOrEqual(48);
			expect(await browserPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
			if (browserPage === page && info.project.name === 'desktop') {
				await panel.screenshot({ path: info.outputPath('support-catalogue-preview.png') });
			}

			await search.fill('equipe');
			await expect(range).toHaveText('1–6 sur 12');
			await next.focus();
			await browserPage.keyboard.press('Enter');
			await expect(range).toHaveText('7–12 sur 12');
			await expect(rows.first().getByRole('link', { name: /^A07 ·/ })).toBeFocused();
			await expect(next).toBeDisabled();
			await scope.selectOption(`lesson:${lesson.id}`);
			await expect(range).toHaveText('1–6 sur 12');
			await next.click();
			const workshop = rows.getByRole('link', { name: exercises[7].title, exact: true });
			await workshop.focus();
			const catalogue = panel.locator('.support-catalogue');
			const supportDialog = browserPage.getByRole('dialog', { name: exercises[7].title, exact: true });
			await browserPage.keyboard.press('Enter');
			await expect(supportDialog).toBeVisible();
			await expect(supportDialog.getByRole('heading', { name: exercises[7].title, exact: true })).toBeFocused();
			await expect(catalogue).toBeVisible();
			await expect(catalogue.getByText('7–12 sur 12', { exact: true })).toBeVisible();
			await expect(browserPage).toHaveURL((url) => url.searchParams.get('atelier') === exercises[7].id);
			await browserPage.keyboard.press('Escape');
			await expect(supportDialog).toBeHidden();
			await expect(search).toHaveValue('equipe');
			await expect(scope).toHaveValue(`lesson:${lesson.id}`);
			await expect(range).toHaveText('7–12 sur 12');
			await expect(workshop).toBeFocused();
			await search.fill('a06');
			await expect(rows).toHaveCount(1);
			await expect(rows.first()).toContainText(exercises[5].title);
			await scope.selectOption('S2');
			await expect(panel.getByText('Aucun support trouvé.', { exact: true })).toBeVisible();
			await panel.getByRole('button', { name: 'Effacer les filtres', exact: true }).click();
			await expect(search).toHaveValue('');
			await expect(search).toBeFocused();
			await expect(scope).toHaveValue('all');
			await expect(range).toHaveText('1–6 sur 59');
			await scope.selectOption('S2');
			await expect(range).toHaveText('1–6 sur 30');
			await expect(rows.first().getByRole('link', { name: exercises[29].title, exact: true })).toBeVisible();
			await scope.selectOption('documents');
			await expect(list).toHaveCount(0);
			await expect(range).toHaveCount(0);
			await expect(slides).toBeVisible();
		}
	} finally {
		await student.close();
	}
});

const gradingRules = (panel: Locator) =>
	panel.locator('summary').filter({ hasText: /^Règles de notation et de retard$/ });

test('student reading preserves long text and opens each rubric independently with the keyboard', async ({
	app,
	page,
	context
}, info) => {
	const instructions =
		'Voici le début\net la suite.\n\n' +
		'Vérifiez tous les livrables et les droits de consultation avant la remise. '.repeat(12) +
		`Référence : ${'ressource'.repeat(24)}. Fin de la consigne.`;
	await activate(page, app);
	await enrichSavedDraft(
		page,
		app,
		instructions,
		[],
		[
			'**Attendu** · Présenter les preuves.',
			'',
			'- 0 point · Aucun livrable vérifiable.',
			'- 10 points · Décrire le parcours et expliquer les écarts constatés pendant les essais.',
			'- 20 points · Démontrer le parcours et joindre les résultats des essais sur deux largeurs.',
			'',
			'Ouvrir [la référence](https://example.test/critere).'
		].join('\n')
	);
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?contexte=${app.ids.publicationContext}`
	);
	const publicPath = await publish(page, app, app.ids.publicationModule, app.ids.publicationContext);
	const publicPage = await context.newPage();
	try {
		await publicPage.goto(app.origin + publicPath);
		const widths = info.project.name === 'mobile' ? [320, 390] : [1440];
		for (const width of widths) {
			for (const reducedMotion of ['no-preference', 'reduce'] as const) {
				for (const current of [page, publicPage]) {
					await current.setViewportSize({ width, height: 900 });
					await current.emulateMedia({ reducedMotion });
				}
				const panels = [
					await selectReview(page, app.ids.publicationContext, dossiersSection, width),
					await selectPublic(publicPage, app.ids.publicationContext, dossiersSection)
				];
				for (const panel of panels) {
					const current = panel.page();
					await current.bringToFront();
					const prose = panel.locator('.instruction-block.instruction-copy');
					await expect(prose).toBeVisible();
					const paragraphs = await prose.getByRole('paragraph').allTextContents();
					expect(paragraphs.map((paragraph) => paragraph.trim()).join('\n\n')).toBe(instructions);
					const proseBounds = await prose.boundingBox();
					expect(proseBounds!.x).toBeGreaterThanOrEqual(0);
					expect(proseBounds!.x + proseBounds!.width).toBeLessThanOrEqual(width + 1);
					expect(
						await prose.evaluate((node) => node.scrollWidth - node.clientWidth),
						'Long words wrap inside the reading area'
					).toBeLessThanOrEqual(1);
					const rubrics = panel.getByRole('region', { name: /^Grille vierge ·/ });
					const rules = gradingRules(panel);
					const quizRubrics = rules.locator('..').getByRole('region', { name: /^Grille vierge ·/ });
					await expect(rubrics).toHaveCount(2);
					await expect(quizRubrics).toHaveCount(0);
					await rules.focus();
					await current.keyboard.press('Enter');
					await expect(rules).toBeFocused();
					await expect(quizRubrics).toHaveCount(2);
					await expect(rubrics).toHaveCount(deadlines.length);
					for (const [index, rubric] of (await rubrics.all()).entries()) {
						const summary = rubric.locator('summary');
						await expect(summary).toBeVisible();
						await expect(summary).toContainText(deadlines[index].label);
						await expect(summary).toContainText('Max. 20 points');
						await expect(rubric.getByText('Qualité du livrable', { exact: true })).toBeHidden();
					}
					const first = rubrics.nth(0);
					const second = quizRubrics.first();
					for (const rubric of [first, second]) {
						await rubric.locator('summary').focus();
						await current.keyboard.press('Enter');
						await expect(rubric.locator('summary')).toBeFocused();
						await expect(rubric.getByText('Qualité du livrable', { exact: true })).toBeVisible();
						await expect(rubric.locator('strong')).toHaveText('Attendu');
						await expect(rubric.getByRole('listitem').filter({ hasText: /^(0|10|20) points? ·/ })).toHaveText([
							'0 point · Aucun livrable vérifiable.',
							'10 points · Décrire le parcours et expliquer les écarts constatés pendant les essais.',
							'20 points · Démontrer le parcours et joindre les résultats des essais sur deux largeurs.'
						]);
						await expect(rubric.getByRole('link', { name: /la référence/ })).toHaveAttribute(
							'href',
							'https://example.test/critere'
						);
					}
					expect(await current.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
						1
					);
					await expect(first.getByText('Qualité du livrable', { exact: true })).toBeVisible();
					await expect(quizRubrics.last().getByText('Qualité du livrable', { exact: true })).toBeHidden();
					await first.locator('summary').focus();
					await current.keyboard.press('Space');
					await expect(first.getByText('Qualité du livrable', { exact: true })).toBeHidden();
					await expect(second.getByText('Qualité du livrable', { exact: true })).toBeVisible();
					await second.locator('summary').focus();
					await current.keyboard.press('Space');
					await expect(second.getByText('Qualité du livrable', { exact: true })).toBeHidden();
					await rules.focus();
					await current.keyboard.press('Space');
					await expect(quizRubrics).toHaveCount(0);
					expect(await current.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
						1
					);
				}
				expect(await pedagogicalContent(panels[0])).toEqual(await pedagogicalContent(panels[1]));
			}
		}
	} finally {
		await publicPage.close();
	}
});

test('unpublished drafts, empty deadlines and an archived legacy context keep honest states', async ({
	app,
	page,
	request
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await activate(page, app);
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.secondModule}/publication?contexte=${app.ids.secondContext}`
	);
	await expect(page.locator('.publication-state')).toContainText(
		'Ce cours n’a pas encore de page publique pour cette classe.'
	);
	expect((await request.get(`${app.origin}/modules/${app.ids.secondContext}`)).status()).toBe(404);
	const width = page.viewportSize()!.width;
	const preview = page.locator(`#review-${app.ids.secondContext}`);
	for (const section of sections) {
		await selectReview(page, app.ids.secondContext, section, width, false);
		await expect(preview.locator('.deadline-reminder')).toHaveCount(0);
		await expect(preview.getByRole('heading', { name: 'Autres échéances', exact: true })).toHaveCount(0);
	}
	const publicPath = await publish(page, app, app.ids.secondModule, app.ids.secondContext);
	await page.goto(app.origin + publicPath);
	for (const section of sections) {
		await selectPublic(page, app.ids.secondContext, section, false);
		await expect(page.locator('.deadline-reminder')).toHaveCount(0);
		await expect(page.getByRole('link', { name: 'Voir les modalités de remise', exact: true })).toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'Autres échéances', exact: true })).toHaveCount(0);
	}
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}/publication?contexte=${app.ids.currentContext}`);
	await expect(page.locator('.publication-state')).toContainText(
		'Ce cours n’a pas encore de page publique pour cette classe.'
	);
	await expect(page.getByRole('button', { name: 'Activer le partage étudiant', exact: true }).first()).toBeEnabled();
	expect((await request.get(`${app.origin}/modules/${app.ids.currentContext}`)).status()).toBe(404);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}/publication?contexte=${app.ids.oldContext}`);
	await expect(page.getByText('Classe archivée', { exact: true })).toBeVisible();
	await expect(page.getByText('Aucun contenu à prévisualiser', { exact: true })).toBeVisible();
	await expect(
		page.getByText('Ce contexte archivé ne possède pas de publication consultable.', {
			exact: true
		})
	).toBeVisible();
	await expect(page.getByRole('navigation', { name: navigationName, exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: /^Sections/ })).toHaveCount(0);
	await expect(page.getByRole('button', { name: /^Publier / })).toHaveCount(0);
	await expect(page.locator('.preview-content .course-section')).toHaveCount(0);
	const legacy = await request.get(`${app.origin}/modules/${app.ids.oldContext}`);
	expect(legacy.status()).toBe(404);
	expect(legacy.headers()['cache-control']).toBe('no-store');
	expect(legacy.headers()['x-robots-tag']).toBe('noindex, nofollow');
	await expect(await legacy.text()).not.toMatch(/Old Student Demo|Private fictional semester comment|Private proposal/);
	// Static empty-state text can arrive before Kit finishes importing the page runtime.
	await expect(page.getByRole('button', { name: 'Actualiser les références', exact: true }).first()).toBeEnabled();
});
