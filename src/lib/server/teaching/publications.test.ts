import { patchModule } from '../agent/patch.js';
import { beforeEach, afterEach, describe, it, expect } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { createDatabase, type Database } from '../db/index.js';
import * as tables from '../db/schema.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { copyModuleToClass, getModule, updateModule, updateClass } from './service.js';
import { editableModule } from '../../teaching/types.js';
import {
	publicationDecisionSchema,
	publicationSnapshotSchema,
	type PublicationSnapshot
} from '../../domain/publication.js';
import {
	decidePublication,
	getPublicationReview,
	getPublicClass,
	getPublicModule,
	getPublicModulePage
} from './publications.js';

let client: Client;
let db: Database;
let ids: Awaited<ReturnType<typeof seedFoundationFixtures>>;
beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	ids = await seedFoundationFixtures(db);
	await db
		.update(tables.modules)
		.set({
			description: 'Public course description.',
			objectives: ['Build an accessible app'],
			sourcePath: '/PRIVATE/local/module',
			preparation: {
				framing: 'PRIVATE preparation',
				nextSteps: 'PRIVATE next steps',
				sourceLinks: []
			}
		})
		.where(eq(tables.modules.id, ids.module));
	await db.insert(tables.assessmentDeadlines).values({
		contextId: ids.currentContext,
		moduleId: ids.module,
		assessmentId: ids.project,
		dueAt: new Date('2026-10-27T22:59:00Z'),
		submissionInstructions: 'Share the repository link in Teams.'
	});
	await db.insert(tables.lessons).values({
		contextId: ids.currentContext,
		title: 'Accessible navigation',
		startsAt: new Date('2026-10-12T07:00:00Z'),
		endsAt: new Date('2026-10-12T10:00:00Z'),
		recap: 'Public recap.',
		toDo: 'Public next task.'
	});
});
afterEach(() => client.close());

async function command(action: 'publish' | 'unpublish' = 'publish', contextId = ids.currentContext) {
	const review = await getPublicationReview(db, ids.module, contextId);
	const selected = review.selected!;
	return publicationDecisionSchema.parse({
		requestId: crypto.randomUUID(),
		contextId,
		action,
		expectedRevision: selected.publicationRevision,
		moduleRevision: selected.moduleRevision,
		contextRevision: selected.contextRevision,
		classRevision: selected.classRevision,
		confirm: true
	});
}
const publish = async () => decidePublication(db, ids.teacher, ids.module, await command());

describe('Public snapshots and teacher decisions', () => {
	it('delivers an ordinary teacher save immediately and keeps private references outside the projection', async () => {
		await publish();
		const module = await getModule(db, ids.module);
		const draft = editableModule(module);
		draft.description = 'Updated for the students';
		draft.preparation.sourceLinks = [{ label: 'Teacher-only material', url: 'https://example.test/teacher' }];
		draft.preparation.progression = [
			{ id: crypto.randomUUID(), title: 'Teacher-only material', exerciseIds: [], resourceIds: [], quizLineIds: [] }
		];
		draft.preparation.workDrafts = [
			{
				id: crypto.randomUUID(),
				title: 'Teacher-only material',
				instructions: 'Teacher-only material',
				criteria: '',
				deliverables: '',
				url: ''
			}
		];
		await updateModule(db, module.id, { ...draft, expectedRevision: module.revision });
		const visible = await getPublicModule(db, ids.currentContext);
		expect(visible.snapshot.description).toBe(draft.description);
		expect(JSON.stringify(visible)).not.toContain('Teacher-only material');
		await expect(
			updateModule(db, module.id, { ...draft, description: 'Concurrent overwrite', expectedRevision: module.revision })
		).rejects.toMatchObject({ status: 409 });
		expect((await getPublicModule(db, ids.currentContext)).snapshot.description).toBe(draft.description);
	});
	it('pauses continuous delivery once without unpublishing, then resumes only after review', async () => {
		await publish();
		const previous = await getPublicModule(db, ids.currentContext);
		const pause = { ...(await command()), action: 'pause' as const };
		expect(publicationDecisionSchema.safeParse(pause).success).toBe(false);
		const result = await decidePublication(db, ids.teacher, ids.module, pause);
		expect(await decidePublication(db, ids.teacher, ids.module, pause)).toEqual(result);
		await expect(
			decidePublication(db, ids.teacher, ids.module, { ...pause, requestId: crypto.randomUUID() })
		).rejects.toMatchObject({ status: 409 });
		const module = await getModule(db, ids.module);
		await updateModule(db, module.id, {
			...editableModule(module),
			description: 'Draft until reviewed',
			expectedRevision: module.revision
		});
		expect(await getPublicModule(db, ids.currentContext)).toEqual(previous);
		expect((await getPublicationReview(db, module.id, ids.currentContext)).selected).toMatchObject({
			continuous: false,
			changed: true,
			status: 'published'
		});
		await publish();
		expect((await getPublicModule(db, ids.currentContext)).snapshot.description).toBe('Draft until reviewed');
	});
	it('keeps an existing private divergence off the public page until the teacher enables delivery', async () => {
		await publish();
		await db.update(tables.modulePublications).set({ continuous: false });
		const old = await getPublicModule(db, ids.currentContext);
		const module = await getModule(db, ids.module);
		await updateModule(db, module.id, {
			...editableModule(module),
			description: 'Unreviewed change',
			expectedRevision: module.revision
		});
		expect(await getPublicModule(db, ids.currentContext)).toEqual(old);
		await publish();
		expect((await getPublicModule(db, ids.currentContext)).snapshot.description).toBe('Unreviewed change');
	});
	it('requires the public-edit mandate, shares only an active link and replays the same agent delivery', async () => {
		await publish();
		const module = await getModule(db, ids.module);
		const input = {
			version: 2 as const,
			moduleId: module.id,
			requestId: crypto.randomUUID(),
			expectedRevision: module.revision,
			shareSaved: true,
			patch: {
				description: 'Shared exercise',
				preparation: { sourceLinks: [{ label: 'Private agent reference', url: 'https://example.test/agent' }] }
			}
		};
		await expect(patchModule(db, ids.teacher, input)).rejects.toMatchObject({ status: 403 });
		const receipt = await patchModule(db, ids.teacher, input, undefined, 'patch_module_draft', true);
		expect(await patchModule(db, ids.teacher, input, undefined, 'patch_module_draft', true)).toEqual(receipt);
		const visible = await getPublicModule(db, ids.currentContext);
		expect(visible.snapshot.description).toBe('Shared exercise');
		expect(JSON.stringify(visible)).not.toContain('Private agent reference');
		await decidePublication(db, ids.teacher, ids.module, await command('unpublish'));
		await patchModule(
			db,
			ids.teacher,
			{
				...input,
				requestId: crypto.randomUUID(),
				expectedRevision: receipt.revision,
				patch: { description: 'Now private' }
			},
			undefined,
			'patch_module_draft',
			true
		);
		await expect(getPublicModule(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
	});
	it('freezes available reader links and excludes hidden resources from the reviewed and published content', async () => {
		const module = await getModule(db, ids.module);
		const hidden = {
			id: crypto.randomUUID(),
			label: 'Hidden handout',
			url: 'https://example.test/hidden',
			kind: 'resource' as const
		};
		const exercise = {
			id: crypto.randomUUID(),
			title: 'Workshop',
			instructions: '',
			solution: '',
			code: '',
			resourceIds: [hidden.id]
		};
		const reference = { label: 'Read the brief', target: { tab: 'dossiers' as const, anchor: 'brief' } };
		const unavailableGeneralRecap = {
			label: 'Read the general recap',
			target: { tab: 'suivi' as const, lesson: 'general' }
		};
		const saved = await updateModule(db, ids.module, {
			...editableModule(module),
			expectedRevision: module.revision,
			resources: [...module.resources, hidden],
			studentContent: {
				instructions: '## Brief {#brief}\n\nRead the instructions.',
				projectInstructions: '',
				exercises: [exercise],
				resourceGroups: [{ id: 'hidden', label: 'Hidden handouts', resourceIds: [hidden.id] }]
			},
			reader: { hiddenResourceIds: [hidden.id], exerciseLinks: { [exercise.id]: [reference, unavailableGeneralRecap] } }
		});
		const draft = (await getPublicationReview(db, ids.module, ids.currentContext)).selected?.draft;
		expect(draft?.reader).toEqual({ exerciseLinks: { [exercise.id]: [reference] } });
		expect(draft?.studentContent.exercises[0].resourceIds).toEqual([]);
		expect(draft?.studentContent.resourceGroups).toEqual([]);
		expect(JSON.stringify(draft)).not.toContain(hidden.id);
		await publish();
		await updateModule(db, ids.module, { ...editableModule(saved), expectedRevision: saved.revision, reader: {} });
		const review = (await getPublicationReview(db, ids.module, ids.currentContext)).selected;
		expect(review?.draft?.resources).toContainEqual(hidden);
		expect(review?.published).toEqual(draft);
		expect((await getPublicModule(db, ids.currentContext)).snapshot).toEqual(draft);
	});
	it('remaps a copied reader to fresh pedagogical identities and drops unselected targets', async () => {
		const module = await getModule(db, ids.module);
		const lesson = module.contexts[0].lessons[0];
		const [exerciseId, documentId, draftId, resourceId, classId] = Array.from({ length: 5 }, () => crypto.randomUUID());
		const resource = {
			id: resourceId,
			label: 'Hidden handout',
			url: 'https://example.test/hidden',
			kind: 'resource' as const
		};
		await db
			.insert(tables.classes)
			.values({ id: classId, name: 'Parallel fictional class', academicYear: '2026-2027' });
		await updateModule(db, ids.module, {
			...editableModule(module),
			expectedRevision: module.revision,
			preparation: {
				...module.preparation,
				progression: [
					{
						id: crypto.randomUUID(),
						title: 'Workshop',
						exerciseIds: [exerciseId],
						resourceIds: [resourceId],
						quizLineIds: []
					}
				]
			},
			resources: [...module.resources, resource],
			studentContent: {
				instructions: '',
				projectInstructions: '',
				exercises: [{ id: exerciseId, title: 'Workshop', instructions: '', solution: '', code: '' }],
				dossiers: [{ assessmentId: ids.project, instructions: 'Project', resourceIds: [resourceId] }],
				referenceDocuments: [
					{
						id: documentId,
						title: 'Case',
						status: 'published',
						semester: 'S1',
						sections: [{ id: 'case', markdown: '## Case' }]
					},
					{
						id: draftId,
						title: 'Draft case',
						status: 'draft',
						semester: 'S1',
						sections: [{ id: 'case', markdown: '## Draft case' }]
					}
				]
			},
			reader: {
				hiddenResourceIds: [resourceId],
				exerciseLinks: {
					[exerciseId]: [
						{ label: 'Open case', target: { tab: 'supports', document: documentId, anchor: 'case' } },
						{ label: 'Open draft', target: { tab: 'supports', document: draftId } },
						{ label: 'Open project', target: { tab: 'dossiers', dossier: ids.project, section: 'consignes' } },
						{ label: 'Open session', target: { tab: 'suivi', lesson: lesson.id } }
					]
				},
				lessonLinks: { [lesson.id]: [{ label: 'Open case', target: { tab: 'supports', document: documentId } }] },
				dossiers: {
					[ids.project]: {
						semester: 'S1',
						introLinks: [{ label: 'Open workshop', target: { tab: 'supports', exercise: exerciseId } }]
					}
				}
			}
		});
		const copy = await copyModuleToClass(db, ids.module, classId);
		const context = copy.contexts[0];
		const copiedExercise = copy.studentContent!.exercises[0].id;
		const copiedDocument = copy.studentContent!.referenceDocuments![0].id;
		const copiedDossier = copy.studentContent!.dossiers![0].assessmentId;
		const copiedResource = copy.resources.find(({ label }) => label === resource.label)!.id;
		expect(context.lessons).toEqual([]);
		expect(copy.preparation.progression?.[0]).toMatchObject({
			title: 'Workshop',
			resourceIds: [copiedResource],
			exerciseIds: [copiedExercise]
		});
		expect(copy.reader?.hiddenResourceIds).toEqual([copiedResource]);
		expect(copy.reader?.lessonLinks).toBeUndefined();
		expect(JSON.stringify(copy.reader)).not.toMatch(
			new RegExp([exerciseId, documentId, draftId, ids.project, resourceId, lesson.id].join('|'))
		);
		const review = (await getPublicationReview(db, copy.id, context.id)).selected!;
		expect(review.draft?.reader).toMatchObject({
			dossiers: {
				[copiedDossier]: {
					semester: 'S1',
					introLinks: [{ label: 'Open workshop', target: { tab: 'supports', exercise: copiedExercise } }]
				}
			},
			exerciseLinks: {
				[copiedExercise]: [
					{ label: 'Open case', target: { tab: 'supports', document: copiedDocument, anchor: 'case' } },
					{ label: 'Open project', target: { tab: 'dossiers', dossier: copiedDossier, section: 'consignes' } }
				]
			}
		});
		expect(JSON.stringify(review.draft)).not.toContain(copiedResource);
		await decidePublication(db, ids.teacher, copy.id, {
			requestId: crypto.randomUUID(),
			contextId: context.id,
			action: 'publish',
			expectedRevision: review.publicationRevision,
			moduleRevision: review.moduleRevision,
			contextRevision: review.contextRevision,
			classRevision: review.classRevision,
			confirm: true
		});
		expect((await getPublicModule(db, context.id)).snapshot).toEqual(review.draft);
	});

	it('defaults daily publication to the current cohort and keeps explicit historical withdrawal accessible', async () => {
		const futureClass = crypto.randomUUID();
		const futureContext = crypto.randomUUID();
		await db.insert(tables.classes).values({ id: futureClass, name: 'Future cohort', academicYear: '2027-2028' });
		await db.insert(tables.teachingContexts).values({
			id: futureContext,
			moduleId: ids.module,
			classId: futureClass,
			className: 'Future cohort',
			academicYear: '2027-2028'
		});
		const review = await getPublicationReview(db, ids.module, undefined, '2026-2027');
		expect(review.contexts.map((context) => context.id)).toEqual([ids.currentContext]);
		expect(review.selected?.context.id).toBe(ids.currentContext);
		const historical = await getPublicationReview(db, ids.module, ids.oldContext, '2026-2027');
		expect(historical.selected?.context).toMatchObject({ id: ids.oldContext, archived: true });
		expect(historical.selected?.draft).toBeNull();
		expect((await getPublicationReview(db, ids.module, undefined, '2028-2029')).selected).toBeNull();
		expect((await getPublicationReview(db, ids.module)).contexts).toHaveLength(3);
	});
	it('keeps drafts private and exposes only class identity in an empty directory', async () => {
		await expect(getPublicModule(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
		expect(await getPublicClass(db, ids.currentClass)).toEqual({
			classId: ids.currentClass,
			className: 'B2 Demo',
			academicYear: '2026-2027',
			modules: []
		});
	});
	it('uses the current class identity independently of reviewed module content', async () => {
		await publish();
		await updateClass(db, ids.currentClass, {
			name: 'B3 Demo renamed',
			academicYear: '2026-2027',
			expectedRevision: 1
		});
		const directory = await getPublicClass(db, ids.currentClass);
		expect(directory).toMatchObject({ className: 'B3 Demo renamed', academicYear: '2026-2027' });
		expect(Object.keys(directory).sort()).toEqual(['academicYear', 'classId', 'className', 'modules']);
		expect(JSON.stringify(directory)).not.toMatch(/PRIVATE|Aline|students|corrections|preparation/);
		expect((await getPublicModule(db, ids.currentContext)).snapshot.className).toBe('B2 Demo');
	});
	it('publishes the exact allowlisted class context without private records or correction writes', async () => {
		const before = await db.select().from(tables.corrections);
		const receipt = await publish();
		const page = await getPublicModule(db, ids.currentContext);
		expect(page.snapshot).toMatchObject({
			version: 2,
			description: 'Public course description.',
			className: 'B2 Demo',
			academicYear: '2026-2027',
			objectives: ['Build an accessible app'],
			recap: '',
			toDo: '',
			deadlines: [
				{
					label: 'Project Demo',
					dueAt: '2026-10-27T22:59:00.000Z',
					submissionInstructions: 'Share the repository link in Teams.'
				}
			]
		});
		expect(page.snapshot.lessonNotes).toHaveLength(1);
		expect(page.snapshot.lessonNotes[0].recap).toBe('Public recap.');
		expect(JSON.stringify(page)).not.toMatch(
			/PRIVATE|Student Demo|semester|teacher@example|demo-repository|Private proposal/
		);
		expect(Object.keys(page).sort()).toEqual(['classPath', 'contextId', 'publishedAt', 'snapshot']);
		expect(page.classPath).toBe('/classes/' + ids.currentClass);
		expect(await getPublicModulePage(db, ids.currentContext)).toEqual({ published: page, classId: ids.currentClass });
		expect(receipt.publicPath).toBe('/modules/' + ids.currentContext);
		expect(await db.select().from(tables.corrections)).toEqual(before);
	});
	it('lists only published snapshot titles and descriptions, never the newest private draft', async () => {
		await publish();
		const before = await getModule(db, ids.module);
		await updateModule(
			db,
			before.id,
			{
				...editableModule(before),
				title: 'PRIVATE changed title',
				expectedRevision: before.revision
			},
			[],
			'patch',
			'private'
		);
		const directory = await getPublicClass(db, ids.currentClass);
		expect(directory.modules).toHaveLength(1);
		expect(directory.modules[0].title).toBe('Demo · Application web');
		expect(JSON.stringify(directory)).not.toMatch(/PRIVATE|Student Demo|studentCount|preparation/);
		expect((await getPublicationReview(db, ids.module, ids.currentContext)).selected?.changed).toBe(true);
	});
	it('updates a changed public link and lesson notes together while retaining an untouched deadline', async () => {
		await publish();
		const oldPage = await getPublicModule(db, ids.currentContext);
		const before = await getModule(db, ids.module);
		const draft = editableModule(before);
		draft.resources[0].url = 'https://example.test/replaced.pdf';
		draft.contexts.find((c) => c.id === ids.currentContext)!.lessons.find((l) => l.recap === 'Public recap.')!.recap =
			'New public recap.';
		await updateModule(db, before.id, { ...draft, expectedRevision: before.revision });
		expect((await getPublicModule(db, ids.currentContext)).snapshot.deadlines).toEqual(oldPage.snapshot.deadlines);
		const current = await getPublicModule(db, ids.currentContext);
		expect(current.snapshot.resources[0].url).toBe('https://example.test/replaced.pdf');
		expect(current.snapshot.lessonNotes[0].recap).toBe('New public recap.');
		expect((await getPublicationReview(db, ids.module, ids.currentContext)).selected?.changed).toBe(false);
	});
	it('requires all reviewed source baselines before publishing a new version', async () => {
		const input = await command();
		await updateClass(db, ids.currentClass, {
			name: 'Updated class identity',
			academicYear: '2026-2027',
			expectedRevision: 1
		});
		await expect(decidePublication(db, ids.teacher, ids.module, input)).rejects.toMatchObject({
			status: 409
		});
		expect((await getPublicClass(db, ids.currentClass)).className).toBe('Updated class identity');
		expect(await db.select().from(tables.publicationReceipts)).toEqual([]);
	});
	it.each(['moduleRevision', 'contextRevision', 'classRevision'] as const)(
		'refuses a stale %s without a publication write',
		async (field) => {
			const input = await command();
			input[field] += 1;
			await expect(decidePublication(db, ids.teacher, ids.module, input)).rejects.toMatchObject({
				status: 409
			});
			await expect(getPublicModule(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
		}
	);
	it('rejects a context from another module without writing either one', async () => {
		const input = await command();
		input.contextId = ids.secondContext;
		await expect(decidePublication(db, ids.teacher, ids.module, input)).rejects.toMatchObject({
			status: 404
		});
		await expect(getPublicationReview(db, ids.module, ids.secondContext)).rejects.toMatchObject({
			status: 404
		});
		expect(await db.select().from(tables.publicationReceipts)).toEqual([]);
	});
	it('replays an identical lost-response request without another revision or new snapshot', async () => {
		const input = await command();
		const first = await decidePublication(db, ids.teacher, ids.module, input);
		expect(await decidePublication(db, ids.teacher, ids.module, input)).toEqual(first);
		expect(await db.select().from(tables.publicationReceipts)).toHaveLength(1);
		expect((await getPublicationReview(db, ids.module, ids.currentContext)).selected?.publicationRevision).toBe(1);
		await expect(
			decidePublication(db, ids.teacher, ids.module, { ...input, action: 'unpublish' })
		).rejects.toMatchObject({ status: 409 });
	});
	it('protects the publication revision from a second teacher decision based on the old page', async () => {
		const input = await command();
		await publish();
		await expect(decidePublication(db, ids.teacher, ids.module, input)).rejects.toMatchObject({
			status: 409
		});
		expect((await getPublicationReview(db, ids.module, ids.currentContext)).selected?.publicationRevision).toBe(1);
	});
	it('unpublishes both public routes immediately and an old publish retry cannot bring the page back', async () => {
		const original = await command();
		const receipt = await decidePublication(db, ids.teacher, ids.module, original);
		const off = await command('unpublish');
		await decidePublication(db, ids.teacher, ids.module, off);
		await expect(getPublicModule(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
		expect((await getPublicClass(db, ids.currentClass)).modules).toEqual([]);
		expect(await decidePublication(db, ids.teacher, ids.module, original)).toEqual(receipt);
		await expect(getPublicModule(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
	});
	it('does not let an old unpublish retry remove a newer explicit republication', async () => {
		await publish();
		const off = await command('unpublish');
		const offReceipt = await decidePublication(db, ids.teacher, ids.module, off);
		const on = await publish();
		expect(on.publicPath).toBe(offReceipt.publicPath);
		expect(on.revision).toBe(3);
		expect(await decidePublication(db, ids.teacher, ids.module, off)).toEqual(offReceipt);
		expect((await getPublicModule(db, ids.currentContext)).snapshot.title).toBe('Demo · Application web');
	});
	it('retains independent public module pages after annual class deletion, and can take them offline', async () => {
		await publish();
		const before = await getPublicModule(db, ids.currentContext);
		await db.delete(tables.classes).where(eq(tables.classes.id, ids.currentClass));
		await expect(getPublicClass(db, ids.currentClass)).rejects.toMatchObject({ status: 404 });
		expect(await getPublicModule(db, ids.currentContext)).toEqual({ ...before, classPath: null });
		expect((await getPublicModulePage(db, ids.currentContext)).classId).toBeNull();
		const review = await getPublicationReview(db, ids.module, ids.currentContext);
		expect(review.selected).toMatchObject({ draft: null, context: { archived: true } });
		await expect(publish()).rejects.toMatchObject({ status: 409 });
		await decidePublication(db, ids.teacher, ids.module, await command('unpublish'));
		await expect(getPublicModule(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
	});
	it('keeps legacy snapshots private until an active context is explicitly republished', async () => {
		await expect(getPublicModule(db, ids.oldContext)).rejects.toMatchObject({ status: 404 });
		expect((await getPublicationReview(db, ids.module, ids.oldContext)).selected?.status).toBe('legacy');
		await db
			.update(tables.modulePublications)
			.set({ contextId: ids.currentContext })
			.where(eq(tables.modulePublications.contextId, ids.oldContext));
		expect((await getPublicationReview(db, ids.module, ids.currentContext)).selected?.status).toBe('legacy');
		await publish();
		expect((await getPublicModule(db, ids.currentContext)).snapshot.version).toBe(2);
	});
	it('fails closed on a malformed or extra-field snapshot and never falls back to a draft', async () => {
		await publish();
		const snapshot = (await getPublicModule(db, ids.currentContext)).snapshot;
		await db
			.update(tables.modulePublications)
			.set({
				snapshot: { ...snapshot, studentNames: ['PRIVATE'] } as unknown as PublicationSnapshot
			})
			.where(eq(tables.modulePublications.contextId, ids.currentContext));
		await expect(getPublicModule(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
		expect((await getPublicClass(db, ids.currentClass)).modules).toEqual([]);
	});
	it('rejects unsafe stored links before publishing and rolls back the action', async () => {
		const input = await command();
		await db.update(tables.resources).set({ url: 'javascript:alert(1)' }).where(eq(tables.resources.id, ids.resource));
		await expect(decidePublication(db, ids.teacher, ids.module, input)).rejects.toMatchObject({
			status: 422
		});
		await expect(getPublicModule(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
		expect(await db.select().from(tables.publicationReceipts)).toEqual([]);
	});
	it('rolls back a snapshot update if saving its receipt fails', async () => {
		await expect(decidePublication(db, crypto.randomUUID(), ids.module, await command())).rejects.toThrow();
		await expect(getPublicModule(db, ids.currentContext)).rejects.toMatchObject({ status: 404 });
	});
	it('does not infer Drive permissions or fetch any external file while publishing', async () => {
		const url = 'https://drive.google.com/file/d/fictional-only/view';
		await db.update(tables.resources).set({ url }).where(eq(tables.resources.id, ids.resource));
		await publish();
		expect((await getPublicModule(db, ids.currentContext)).snapshot.resources[0].url).toBe(url);
		expect((await db.select().from(tables.resources))[0].url).toBe(url);
	});
	it('strictly validates commands and public metadata, with no submitted payload or execution fields', async () => {
		const input = await command();
		expect(publicationDecisionSchema.safeParse({ ...input, snapshot: { private: true } }).success).toBe(false);
		expect(publicationDecisionSchema.safeParse({ ...input, confirm: false }).success).toBe(false);
		expect(publicationDecisionSchema.safeParse({ ...input, expectedRevision: 1.5 }).success).toBe(false);
		const snapshot = (await getPublicationReview(db, ids.module, ids.currentContext)).selected!.draft!;
		expect(publicationSnapshotSchema.safeParse({ ...snapshot, preparation: {} }).success).toBe(false);
	});
});
