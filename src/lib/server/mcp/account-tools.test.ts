import { createClient } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createDatabase } from '../db/index.js';
import { oauthClient, oauthConsent, passkey, user } from '../db/schema.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { accountOperations, teacherProfileUpdateSchema } from './account-tools.js';

let client: ReturnType<typeof createClient>;
let db: ReturnType<typeof createDatabase>;
let teacherId: string;
const origin = 'https://campus.example.test';

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	teacherId = (await seedFoundationFixtures(db)).teacher;
});
afterEach(() => client.close());

it('reads and updates just the authenticated teacher profile with safe identical retries', async () => {
	const account = accountOperations(db, teacherId, origin);
	const original = await account.readProfile();
	expect(original).toMatchObject({ name: 'Teacher Demo', email: 'teacher@example.test' });
	const edit = { name: '  Professeur fictif  ', expectedRevision: original.revision };
	const parsed = teacherProfileUpdateSchema.parse(edit);
	const saved = await account.updateProfile(parsed);
	expect(saved.name).toBe('Professeur fictif');
	expect(saved.revision).toBeGreaterThan(original.revision);
	expect(await account.updateProfile(parsed)).toEqual(saved);
	await expect(account.updateProfile({ ...edit, name: 'Stale update' })).rejects.toMatchObject({ status: 409 });
	expect(teacherProfileUpdateSchema.safeParse({ ...edit, email: 'untrusted@example.test' }).success).toBe(false);
	await expect(accountOperations(db, crypto.randomUUID(), origin).readProfile()).rejects.toMatchObject({ status: 404 });
});

it('shows only friendly passkey metadata, refuses stale reviews and serializes the last-key guard', async () => {
	const account = accountOperations(db, teacherId, origin);
	const firstId = crypto.randomUUID();
	const secondId = crypto.randomUUID();
	for (const [id, name] of [
		[firstId, 'Ordinateur'],
		[secondId, 'Téléphone']
	]) {
		await db.insert(passkey).values({
			id,
			name,
			userId: teacherId,
			publicKey: 'FIXTURE_KEY_MATERIAL',
			credentialID: 'fixture-' + id,
			counter: 0,
			deviceType: 'singleDevice',
			backedUp: false,
			createdAt: new Date('2026-10-12T08:00:00Z')
		});
	}
	const { credentials } = await account.listPasskeys();
	expect(credentials.map(({ name }) => name).sort()).toEqual(['Ordinateur', 'Téléphone']);
	expect(JSON.stringify(credentials)).not.toMatch(
		/FIXTURE_KEY_MATERIAL|fixture-|credentialID|publicKey|counter|userId/
	);
	const first = credentials.find(({ id }) => id === firstId)!;
	await db.update(passkey).set({ name: 'Ordinateur renommé' }).where(eq(passkey.id, firstId));
	const command = { id: first.id, reviewedVersion: first.reviewedVersion };
	await expect(account.reviewPasskeyDeletion(command)).rejects.toMatchObject({ status: 409 });
	await expect(account.deletePasskey(command)).rejects.toMatchObject({ status: 409 });
	const refreshed = (await account.listPasskeys()).credentials.find(({ id }) => id === firstId)!;
	await expect(
		account.reviewPasskeyDeletion({ id: refreshed.id, reviewedVersion: refreshed.reviewedVersion })
	).resolves.toMatchObject({ name: 'Ordinateur renommé' });
	await expect(
		account.deletePasskey({ id: refreshed.id, reviewedVersion: refreshed.reviewedVersion })
	).resolves.toEqual({ id: firstId, deleted: true });
	const remaining = (await account.listPasskeys()).credentials[0];
	await expect(
		account.deletePasskey({ id: remaining.id, reviewedVersion: remaining.reviewedVersion })
	).rejects.toMatchObject({ status: 409 });
	expect((await account.listPasskeys()).credentials.map(({ id }) => id)).toEqual([secondId]);
});

it('excludes credential material from application reads and lets only the reviewed teacher revoke a grant', async () => {
	const account = accountOperations(db, teacherId, origin);
	const id = crypto.randomUUID();
	const now = new Date('2026-10-12T08:00:00Z');
	const clientId = 'codex-fixture';
	await db.insert(oauthClient).values({
		id: crypto.randomUUID(),
		clientId,
		clientSecret: 'FICTIONAL_SECRET',
		name: 'Codex fictif',
		redirectUris: '["http://127.0.0.1:7777/callback"]'
	});
	await db.insert(oauthConsent).values({
		id,
		clientId,
		userId: teacherId,
		scopes: '["modules:read"]',
		grantReference: 'persistent:internal-fixture',
		createdAt: now,
		updatedAt: now
	});
	const { applications } = await account.listApplications();
	const [application] = applications;
	expect(application).toMatchObject({ id, clientId, name: 'Codex fictif', scopes: ['modules:read'] });
	expect(JSON.stringify(applications)).not.toMatch(/FICTIONAL_SECRET|internal-fixture|callback/);
	const command = { id, reviewedVersion: application.reviewedVersion };
	await db
		.update(oauthConsent)
		.set({ grantReference: 'persistent:replacement-fixture' })
		.where(eq(oauthConsent.id, id));
	await expect(account.revokeApplication(command)).rejects.toMatchObject({ status: 409 });
	const fresh = (await account.listApplications()).applications[0];
	const reviewed = { id, reviewedVersion: fresh.reviewedVersion };
	await expect(accountOperations(db, crypto.randomUUID(), origin).revokeApplication(reviewed)).rejects.toMatchObject({
		status: 409
	});
	await expect(account.reviewApplicationRevocation(reviewed)).resolves.toMatchObject({ id, name: 'Codex fictif' });
	await expect(account.revokeApplication(reviewed)).resolves.toEqual({ id, revoked: true });
	expect(await account.listApplications()).toEqual({ applications: [] });
	expect(await account.beginApplicationConsent()).toEqual({
		url: `${origin}/enseignant/applications`,
		requires: 'client-oauth-authorization'
	});
	expect(await db.select({ role: user.role }).from(user)).toEqual([{ role: 'teacher' }]);
});
