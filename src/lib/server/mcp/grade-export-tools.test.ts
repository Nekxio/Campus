import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { mkdtemp, stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readPdfText } from '../../../../tests/browser/support/pdf.js';
import { createDatabase } from '../db/index.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { seedOralDefense } from '../db/testing/oral-defense-fixtures.js';
import { getFinalGradeExport, getStudentGradeExport } from '../teaching/grade-export.js';
import { applyGradeDecision, gradeReviewToken } from '../teaching/grade-finalization.js';
import { saveOralPassage } from '../teaching/oral-defense.js';
import { getGradeGrid, saveSemesterComment } from '../teaching/grading.js';
import { decideAnnualYear, getAnnualData } from '../teaching/annual.js';
import { getClassGradeExportStatus, getStudentGradeExportStatus } from './grade-export-tools.js';

let client: ReturnType<typeof createClient>;
let db: ReturnType<typeof createDatabase>;
let owner: Awaited<ReturnType<typeof seedFoundationFixtures>>;
let fixture: Awaited<ReturnType<typeof seedOralDefense>>;

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	owner = await seedFoundationFixtures(db);
	fixture = await seedOralDefense(db);
});
afterEach(() => client.close());

const render = (kind: string, document: unknown, path: string) =>
	new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
		const child = spawn(process.execPath, ['--import=tsx', 'scripts/campus-grade-pdf.ts', kind, path], {
			stdio: ['pipe', 'ignore', 'pipe']
		});
		let stderr = '';
		child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk));
		child.once('error', reject);
		child.once('close', (code) => resolve({ code, stderr }));
		child.stdin.end(JSON.stringify({ document }));
	});

it('keeps an individual diagnostic scoped to the roster entry and hides links in archived years', async () => {
	const [first, second] = fixture.members;
	const { contextId } = fixture;
	const classStatus = await getClassGradeExportStatus(db, contextId);
	expect(classStatus).toMatchObject({
		ready: false,
		correction: {
			studentId: first.id,
			name: first.name,
			assessmentId: fixture.oral.id,
			path: `/enseignant/notation/${contextId}/${first.id}?evaluation=${fixture.oral.id}`
		}
	});
	const studentStatus = await getStudentGradeExportStatus(db, contextId, second.id);
	expect(studentStatus).toMatchObject({
		ready: false,
		correction: {
			studentId: second.id,
			name: second.name,
			assessmentId: fixture.oral.id,
			path: `/enseignant/notation/${contextId}/${second.id}?evaluation=${fixture.oral.id}`
		}
	});
	expect(JSON.stringify(studentStatus)).not.toContain(first.name);
	await expect(getStudentGradeExportStatus(db, contextId, owner.oldStudent)).rejects.toMatchObject({ status: 404 });
	const { selected } = await getAnnualData(db, owner.teacher, fixture.academicYear);
	await decideAnnualYear(db, owner.teacher, {
		action: 'archive',
		academicYear: fixture.academicYear,
		requestId: crypto.randomUUID(),
		reviewToken: selected!.reviewToken,
		pdfsKept: false,
		typedYear: ''
	});
	expect(await getClassGradeExportStatus(db, contextId)).toMatchObject({ ready: false, correction: null });
	expect(await getStudentGradeExportStatus(db, contextId, second.id)).toMatchObject({ ready: false, correction: null });
});

it(
	'renders both finalized PDF projections locally, rejects incomplete and foreign data, and preserves output on retry',
	{ timeout: 30000 },
	async () => {
		const [first, second] = fixture.members;
		const { contextId } = fixture;
		await expect(getStudentGradeExport(db, contextId, owner.oldStudent)).rejects.toMatchObject({ status: 404 });
		await expect(getStudentGradeExport(db, contextId, second.id)).rejects.toMatchObject({ status: 409 });
		await expect(getFinalGradeExport(db, contextId)).rejects.toMatchObject({ status: 409 });
		await saveSemesterComment(db, contextId, first.id, { expectedRevision: 0, content: 'FICTIVE_PRIVATE_COMMENT' });
		await saveOralPassage(db, owner.teacher, contextId, fixture.oral.id, {
			requestId: crypto.randomUUID(),
			contextRevision: fixture.contextRevision,
			rubricRevision: fixture.rubricRevision,
			students: fixture.members.map(({ id }, index) => ({
				studentId: id,
				expectedRevision: 0,
				status: 'graded',
				observation: 'FICTIVE_PRIVATE_OBSERVATION',
				scores: fixture.oral.lines.map(({ id, maxPoints }) => ({ lineId: id, points: maxPoints - index }))
			}))
		});
		const directory = await mkdtemp(join(tmpdir(), 'campus-grade-pdf-'));
		const individualPath = join(directory, 'individual.pdf');
		const classPath = join(directory, 'class.pdf');
		const rejectedPath = join(directory, 'rejected.pdf');
		const { finalizedAt } = await applyGradeDecision(db, {
			contextId,
			action: 'finalize',
			requestId: crypto.randomUUID(),
			reviewToken: await gradeReviewToken(await getGradeGrid(db, fixture.moduleId, contextId))
		});
		const finalizedLabel =
			'Résultats finalisés le ' + new Date(finalizedAt!).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
		const individual = await getStudentGradeExport(db, contextId, first.id);
		const group = await getFinalGradeExport(db, contextId);
		expect(
			await render('student', { ...individual, results: [{ ...individual.results[0], mark: null }] }, rejectedPath)
		).toMatchObject({ code: 1 });
		await expect(stat(rejectedPath)).rejects.toMatchObject({ code: 'ENOENT' });
		expect(await render('student', individual, individualPath)).toEqual({ code: 0, stderr: '' });
		expect(await render('class', group, classPath)).toEqual({ code: 0, stderr: '' });
		expect(await render('class', group, individualPath)).toMatchObject({ code: 1 });
		expect((await stat(individualPath)).mode & 0o777).toBe(0o600);
		const individualText = await readPdfText(individualPath);
		expect(individualText).toContain(finalizedLabel);
		expect(individualText).toContain(first.name);
		expect(individualText).toContain('Démonstration');
		expect(individualText).toContain('20,0');
		expect(individualText).not.toMatch(new RegExp(`${second.name}|17,0|FICTIVE_PRIVATE_`));
		const classText = await readPdfText(classPath);
		expect(classText).toContain(finalizedLabel);
		for (const student of fixture.members) expect(classText).toContain(student.name);
		expect(classText).not.toMatch(/FICTIVE_PRIVATE_|Démonstration/);
		expect(await getClassGradeExportStatus(db, contextId)).toMatchObject({ ready: true, correction: null });
	}
);
