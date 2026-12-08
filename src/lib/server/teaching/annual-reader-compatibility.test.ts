import { createClient, type Client } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { AnnualAction } from '../../domain/annual.js';
import { createDatabase, type Database } from '../db/index.js';
import * as t from '../db/schema.js';
import { decideAnnualYear, getAnnualData } from './annual.js';

const academicYear = '2026-2027';
const teacherId = 'teacher-demo';
const moduleId = '00000000-0000-4000-8000-000000000001';
const contextId = '00000000-0000-4000-8000-000000000002';
const resource = {
	id: '00000000-0000-4000-8000-000000000003',
	kind: 'resource' as const,
	label: 'Demo handout',
	url: 'https://example.test/handout'
};
const createdAt = new Date('2026-10-12T08:00:00Z');
const reviewedBeforeUpgrade: AnnualAction = {
	academicYear,
	action: 'archive',
	// Issued for this fixture by the annual service before migration 0020.
	reviewToken: '34275d00a77d2ea409849aa5f022c7c4c35d6f8fd2f53bfc72a43841bbf32c2e',
	requestId: '00000000-0000-4000-8000-000000000004',
	typedYear: '',
	pdfsKept: false
};
let client: Client, db: Database;

const seedReview = async () => {
	await db.insert(t.user).values({ id: teacherId, name: 'Teacher Demo', email: 'teacher@example.test' });
	await db.insert(t.modules).values({ id: moduleId, title: 'Demo module', createdAt });
	await db
		.insert(t.teachingContexts)
		.values({ id: contextId, moduleId, className: 'Demo class', academicYear, createdAt });
	await db.insert(t.resources).values({ ...resource, moduleId });
	await db.insert(t.publicModuleLinks).values({ id: contextId, moduleId, contextId, publishedContextId: contextId });
	await db.insert(t.modulePublications).values({
		id: contextId,
		contextId,
		sourceRevision: 1,
		publishedAt: createdAt,
		snapshot: {
			version: 2,
			title: 'Demo module',
			description: '',
			className: 'Demo class',
			academicYear,
			objectives: [],
			recap: '',
			toDo: '',
			lessonNotes: [],
			deadlines: [],
			rubric: [],
			resources: [resource],
			studentContent: { instructions: '', projectInstructions: '', exercises: [] }
		}
	});
};

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	await seedReview();
});
afterEach(() => client.close());

it('accepts a review issued before reader defaults existed and replays its exact receipt', async () => {
	expect((await getAnnualData(db, teacherId, academicYear)).selected?.reviewToken).toBe(
		reviewedBeforeUpgrade.reviewToken
	);
	const receipt = await decideAnnualYear(db, teacherId, reviewedBeforeUpgrade);
	expect((await getAnnualData(db, teacherId, academicYear)).selected?.status).toBe('archived');
	expect(await decideAnnualYear(db, teacherId, reviewedBeforeUpgrade)).toEqual(receipt);
});

it.each([
	[
		'module reader',
		() =>
			db
				.update(t.modules)
				.set({ reader: { hiddenResourceIds: [resource.id] } })
				.where(eq(t.modules.id, moduleId))
	],
	[
		'publication reader',
		() =>
			db
				.update(t.modulePublications)
				.set({ legacyReader: JSON.stringify({ publicId: contextId, reader: { hiddenResourceIds: [resource.id] } }) })
				.where(eq(t.modulePublications.contextId, contextId))
	]
])('requires a new review after a change to the %s without a revision bump', async (_label, changeReader) => {
	const command = {
		...reviewedBeforeUpgrade,
		reviewToken: (await getAnnualData(db, teacherId, academicYear)).selected!.reviewToken
	};
	// Migration backfills the configuration without incrementing row revisions.
	await changeReader();
	await expect(decideAnnualYear(db, teacherId, command)).rejects.toMatchObject({ status: 409 });
});
