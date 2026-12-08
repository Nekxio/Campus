import { z } from 'zod';
import { error } from '@sveltejs/kit';
import { importFingerprint } from '../../domain/module-import.js';
import { profileSchema } from '../../domain/profile.js';
import { listTeacherPasskeys, deleteReviewedPasskey, reviewPasskeyDeletion } from '../auth/passkeys.js';
import { readTeacherProfile, saveTeacherName } from '../auth/profile-data.js';
import type { Database } from '../db/index.js';
import { readApplications, revokeApplicationInDatabase } from './consent.js';

export const teacherProfileUpdateSchema = profileSchema.extend({ expectedRevision: z.int().nonnegative() });
export const reviewedTeacherAccountTargetSchema = z.strictObject({
	id: z.string().min(1).max(128),
	reviewedVersion: z.string().regex(/^[a-f0-9]{64}$/)
});

type ReviewedTarget = z.infer<typeof reviewedTeacherAccountTargetSchema>;
const publicGrantVersion = (row: { id: string; reviewedVersion: string }) =>
	importFingerprint({
		id: row.id,
		version: row.reviewedVersion
	});

export const accountOperations = (
	db: Pick<Database, 'select' | 'update' | 'transaction'>,
	teacherId: string,
	origin: string
) => {
	const list = () => readApplications(db, teacherId);
	const reviewedApplication = async (command: ReviewedTarget) => {
		const application = (await list()).find(({ id }) => id === command.id);
		if (!application || (await publicGrantVersion(application)) !== command.reviewedVersion)
			error(409, 'Cette autorisation a changé. Actualisez avant de décider.');
		return application;
	};
	return {
		readProfile: () => readTeacherProfile(db, teacherId),
		updateProfile: ({ expectedRevision, ...input }: z.infer<typeof teacherProfileUpdateSchema>) =>
			saveTeacherName(db, teacherId, input, expectedRevision),
		listPasskeys: async () => ({ credentials: await listTeacherPasskeys(db, teacherId) }),
		reviewPasskeyDeletion: (command: ReviewedTarget) => reviewPasskeyDeletion(db, teacherId, command),
		deletePasskey: (command: ReviewedTarget) => deleteReviewedPasskey(db, teacherId, command),
		listApplications: async () => ({
			applications: await Promise.all(
				(await list()).map(async (row) => ({
					id: row.id,
					clientId: row.clientId,
					name: row.name,
					scopes: row.scopes,
					createdAt: row.createdAt,
					reviewedVersion: await publicGrantVersion(row)
				}))
			)
		}),
		reviewApplicationRevocation: async (command: ReviewedTarget) => {
			const { id, clientId, name } = await reviewedApplication(command);
			return { id, clientId, name, reviewedVersion: command.reviewedVersion };
		},
		revokeApplication: async (command: ReviewedTarget) => {
			const { id, reviewedVersion } = await reviewedApplication(command);
			const { revoked } = await revokeApplicationInDatabase(db, teacherId, { id, reviewedVersion });
			return { id, revoked };
		},
		beginApplicationConsent: async () => ({
			url: new URL('/enseignant/applications', origin).href,
			requires: 'client-oauth-authorization' as const
		})
	};
};
