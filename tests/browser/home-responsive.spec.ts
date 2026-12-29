import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import type { HomeData, ModuleDetail, ModuleSummary } from '../../src/lib/teaching/types.js';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionReceipt } from './support/form-actions.js';
import type { BrowserFixture } from './support/process.js';

const calendar = { month: '2026-10', lessonDates: ['2026-10-05', '2026-10-26'] };
const module: ModuleSummary = {
	id: 'home-demo-one',
	title: 'Design d’interface',
	description: '',
	revision: 1,
	resourceCount: 0,
	classes: [{ id: 'home-class-one', name: 'B2 Demo', academicYear: '2026-2027' }]
};
const longModule: ModuleSummary = {
	...module,
	id: 'home-demo-long',
	title: 'Atelier — ' + 'InterfacesSansCoupure'.repeat(12) + ' 日本語 👩🏽‍🏫',
	resourceCount: 125,
	classes: [
		{ id: 'home-class-long', name: 'ClasseSansCoupure'.repeat(8), academicYear: '2026-2027' },
		{ id: 'home-class-old', name: 'B1 历史', academicYear: '2025-2026' }
	]
};
const many = [
	module,
	longModule,
	...Array.from({ length: 6 }, (_, index) => ({
		...module,
		id: `home-demo-extra-${index}`,
		title: `Module fictif ${index + 3}`,
		classes: []
	}))
];
const states: Record<string, HomeData> = {
	zero: { modules: [], calendar, nextLesson: null },
	one: { modules: [module], calendar, nextLesson: null },
	many: { modules: many, calendar, nextLesson: null },
	lesson: {
		modules: many,
		calendar,
		nextLesson: {
			moduleId: longModule.id,
			contextId: 'home-context-long',
			classId: 'home-class-long',
			moduleTitle: longModule.title,
			className: longModule.classes[0].name,
			academicYear: '2026-2027',
			title: 'Séance de préparation 日本語',
			startsAt: '2099-01-15T08:00:00.000Z',
			endsAt: '2099-01-15T10:00:00.000Z'
		}
	}
};

async function renderRoute(app: BrowserFixture, info: TestInfo) {
	const relative = 'src/routes/__home-responsive/+page.svelte';
	const route = join(app.manifest.directory, relative);
	const source = `<script lang="ts">
import { page } from '$app/state';
import TeacherHome from '#lib/components/teacher/TeacherHome.svelte';
import type { HomeData } from '#lib/teaching/types.js';
const states: Record<string, HomeData> = ${JSON.stringify(states)};
const data = $derived(states[page.url.searchParams.get('state') ?? 'one'] ?? states.one);
</script>
<TeacherHome userName="Enseignant fictif" {data} />`;
	await mkdir(join(app.manifest.directory, 'src/routes/__home-responsive'), { recursive: true });
	await writeFile(route, source);
	await mkdir(join(app.manifest.directory, 'src/routes/__module-library'), { recursive: true });
	await writeFile(
		join(app.manifest.directory, 'src/routes/__module-library/+page.svelte'),
		`<script lang="ts">
import { page } from '$app/state';
import ModuleLibrary from '#lib/components/teacher/ModuleLibrary.svelte';
import TeacherWorkspace from '#lib/components/teaching/TeacherWorkspace.svelte';
import type { ModuleSummary } from '#lib/teaching/types.js';
const modulesByState: Record<string, ModuleSummary[]> = ${JSON.stringify(Object.fromEntries(Object.entries(states).map(([state, value]) => [state, value.modules])))};
const modules = $derived(modulesByState[page.url.searchParams.get('state') ?? 'one'] ?? modulesByState.one);
</script><TeacherWorkspace userName="Enseignant fictif" active="modules" title="Modules"><ModuleLibrary {modules} /></TeacherWorkspace>`
	);
	await writeFile(
		info.outputPath('fixture-route.json'),
		JSON.stringify(
			{
				path: relative,
				sha256: createHash('sha256').update(source).digest('hex'),
				addedAfterInitialManifest: true,
				cleanup: 'Owned app.stop removes the entire disposable fixture.'
			},
			null,
			2
		)
	);
	for (const [path, heading] of [
		['/__home-responsive', 'Mon atelier'],
		['/__module-library', 'Mes cours']
	]) {
		await expect
			.poll(
				async () => {
					const response = await fetch(app.origin + path);
					return response.ok && (await response.text()).includes(heading);
				},
				{ timeout: 60000 }
			)
			.toBe(true);
	}
}

const intervention = (page: Page) => page.getByRole('region', { name: 'Prochaine séance' });
const month = (page: Page) => page.locator('.calendar-disclosure:has(> summary:visible)');

test('home uses a temporary rail when enlarged text leaves too little room', async ({ page, app }) => {
	await activate(page, app);
	const toggle = page.locator('#sidebar-toggle');
	const preference = () => page.evaluate(async () => (await cookieStore.get('sidebar_state'))?.value);
	const initial = await preference();
	await page.setViewportSize({ width: 768, height: 900 });
	await expect(toggle).toHaveAttribute('aria-expanded', 'true');
	await page.locator('html').evaluate((root) => (root.style.fontSize = '32px'));
	for (const width of [768, 1280]) {
		await page.setViewportSize({ width, height: 900 });
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await expect(month(page).locator('summary')).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Mon atelier' })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Créer un cours', exact: true })).toBeInViewport();
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
	}
	const account = page.getByRole('button', { name: /Menu utilisateur de/ });
	await account.press('Enter');
	await expect(page.getByRole('menuitem', { name: 'Applications connectées' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(account).toBeFocused();
	await page
		.getByRole('navigation', { name: 'Navigation principale' })
		.getByRole('link', { name: 'Mes cours' })
		.click();
	await expect(page).toHaveURL(app.origin + '/enseignant/modules');
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await page.goBack();
	await expect(page).toHaveURL(app.origin + '/');
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await page.locator('html').evaluate((root) => root.style.removeProperty('font-size'));
	await expect(toggle).toHaveAttribute('aria-expanded', 'true');
	expect(await preference()).toBe(initial);
	await page.keyboard.down('Control');
	await page.keyboard.down('b');
	await page.keyboard.down('b');
	await page.keyboard.up('b');
	await page.keyboard.up('Control');
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await page.locator('html').evaluate((root) => (root.style.fontSize = '32px'));
	await expect(month(page).locator('summary')).toBeVisible();
	await page.locator('html').evaluate((root) => root.style.removeProperty('font-size'));
	await expect(month(page).locator('summary')).toBeHidden();
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	expect(await preference()).toBe('false');
});

async function visibleKeyboardFocus(control: Locator) {
	await expect(control).toBeFocused();
	const focus = await control.evaluate((element) => {
		const style = getComputedStyle(element);
		return {
			visible: element.matches(':focus-visible'),
			outline: style.outlineStyle,
			width: parseFloat(style.outlineWidth)
		};
	});
	expect(focus.visible).toBe(true);
	expect(focus.outline).not.toBe('none');
	expect(focus.width).toBeGreaterThanOrEqual(2);
}

async function capture(page: Page, info: TestInfo, name: string) {
	await page.evaluate(() => window.scrollTo(0, 0));
	await page.screenshot({ path: info.outputPath(`${name}-viewport.png`), animations: 'disabled' });
	await page.screenshot({
		path: info.outputPath(`${name}-page.png`),
		fullPage: true,
		animations: 'disabled'
	});
}

// The route is a rendering fixture in the disposable copy, never a production seam or database purge.
test('home calendar, search and destinations retain keyboard and touch access @mobile', async ({ page, app }, info) => {
	await renderRoute(app, info);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto(`${app.origin}/__home-responsive?state=one`, { waitUntil: 'networkidle' });
	if (info.project.name === 'desktop') {
		await expect(page.getByRole('region', { name: 'Calendrier des séances' })).toBeVisible();
		await page.setViewportSize({ width: 390, height: 844 });
	}
	const summary = month(page).locator('summary');
	await page.keyboard.press('Tab');
	await summary.focus();
	for (const key of ['Enter', 'Space']) {
		await page.keyboard.press(key);
		await expect(month(page)).toHaveAttribute('open', '');
		await visibleKeyboardFocus(summary);
		await page.keyboard.press(key);
		await expect(month(page)).not.toHaveAttribute('open', '');
		await visibleKeyboardFocus(summary);
		await expect(page.locator('.lesson-calendar:visible')).toHaveCount(0);
	}
	if (info.project.name === 'mobile') {
		await summary.tap();
		await expect(month(page)).toHaveAttribute('open', '');
		await summary.tap();
		await expect(month(page)).not.toHaveAttribute('open', '');
	}
	await page.goto(`${app.origin}/__module-library?state=one`);
	const search = page.getByRole('searchbox', { name: 'Rechercher un cours', exact: true });
	await search.fill('Introuvable');
	await expect(page.getByRole('status')).toHaveText('0 cours affiché sur 1');
	await expect(page.getByText('Aucun cours trouvé', { exact: true })).toBeVisible();
	await expect(page.getByText('Aucun cours créé', { exact: true })).toHaveCount(0);
	const reset = page.getByRole('button', { name: 'Réinitialiser la recherche', exact: true });
	await reset.focus();
	await page.keyboard.press('Enter');
	await visibleKeyboardFocus(search);
	await expect(search).toHaveValue('');
	await expect(page.getByRole('status')).toHaveText('1 cours affiché sur 1');
	await search.fill('  DESIGN  ');
	await expect(page.getByRole('status')).toHaveText('1 cours affiché sur 1');
	await expect(page.getByRole('heading', { name: module.title, exact: true })).toBeVisible();
	const preparation = page.getByRole('navigation', { name: `Travailler sur ${module.title}` }).getByRole('link', {
		name: 'Préparer',
		exact: true
	});
	await expect(preparation).toHaveAttribute('href', `/enseignant/modules/${module.id}?section=preparation`);
	await page.setViewportSize({ width: 320, height: 640 });
	for (const url of ['/__home-responsive?state=lesson', '/__module-library?state=many']) {
		await page.goto(app.origin + url);
		await expect(page.getByRole('heading', { name: longModule.title, exact: true }).first()).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
	}
	await page.goto(`${app.origin}/__home-responsive?state=zero`);
	await expect(intervention(page).getByRole('link', { name: 'Choisir un cours', exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Créer un cours', exact: true })).toHaveAttribute(
		'href',
		'/enseignant/modules/nouveau'
	);
	await activate(page, app);
	await page.goto(`${app.origin}/__module-library?state=zero`, { waitUntil: 'networkidle' });
	await expect(page.getByRole('link', { name: 'Créer un cours', exact: true })).toHaveCount(1);
	await page.getByRole('link', { name: 'Créer un cours', exact: true }).click();
	await expect(page).toHaveURL(app.origin + '/enseignant/modules/nouveau');
	await readyModuleEditor(page);
});

test('real home keeps the saved future lesson and exact class/context destinations', async ({ page, app }, info) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}`);
	await readyModuleEditor(page);
	const selector = page.getByLabel('Section du cours', { exact: true });
	if (await selector.isVisible()) await selector.selectOption('planning');
	else await page.getByRole('tab', { name: 'Classe et planning', exact: false }).click();
	await page.getByRole('button', { name: 'Ajouter une séance', exact: true }).click();
	await page.getByLabel('Intitulé de la séance', { exact: true }).last().fill('Séance future fictive 016');
	await page.getByLabel('Début', { exact: true }).last().fill('2099-01-15T09:00');
	await page.getByLabel('Fin', { exact: true }).last().fill('2099-01-15T11:00');
	const savedResponse = page.waitForResponse(
		(response) =>
			response.url().endsWith(`/enseignant/modules/${app.ids.publicationModule}?/saveModule`) &&
			response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
	const response = await savedResponse;
	expect(response.status()).toBe(200);
	const saved = await readFormActionReceipt<ModuleDetail>(response);
	const context = saved.contexts.find((value) =>
		value.lessons.some((lesson) => lesson.title === 'Séance future fictive 016')
	);
	expect(context).toBeDefined();
	await page.goto(app.origin + '/');
	const next = intervention(page);
	await expect(next.getByRole('heading', { name: saved.title, exact: true })).toBeVisible();
	await expect(next.getByText('Séance future fictive 016', { exact: true })).toBeVisible();
	await expect(next.getByText('B2 Demo', { exact: true })).toBeVisible();
	await expect(next.locator('time')).toHaveAttribute('datetime', '2099-01-15T08:00:00.000Z');
	await expect(next.locator('time')).toContainText('09:00');
	const scope = new URLSearchParams({ classe: context!.classId, contexte: context!.id }).toString();
	const lesson = context!.lessons.find((item) => item.title === 'Séance future fictive 016')!;
	const preparation = next.getByRole('link', { name: 'Ouvrir les contenus', exact: true });
	await expect(preparation).toHaveAttribute(
		'href',
		`/enseignant/modules/${saved.id}/atelier?${scope}&rubrique=supports&seance=${lesson.id}`
	);
	await expect(next.getByRole('link', { name: 'Voir le planning', exact: true })).toHaveAttribute(
		'href',
		`/enseignant/modules/${saved.id}?section=planning&${scope}#${lesson.id}-title`
	);
	await expect(page.getByRole('navigation', { name: 'Continuer le travail' })).toHaveCount(0);
	await capture(page, info, 'real-saved-lesson');
	await preparation.click();
	await expect(page).toHaveURL(
		`${app.origin}/enseignant/modules/${saved.id}/atelier?${scope}&rubrique=supports&seance=${lesson.id}`
	);
});
