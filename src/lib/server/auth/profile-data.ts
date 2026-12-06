import { recordTeacherActivity } from '../mcp/activity.js';
import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { profileSchema, type ProfileInput } from '../../domain/profile.js';
import type { Database } from '../db/index.js';
import { user } from '../db/schema.js';

const profileOwner = (teacherId: string) => and(eq(user.id, teacherId), eq(user.role, 'teacher'));

export const readTeacherProfile = async (db: Pick<Database, 'select'>, teacherId: string) => {
	const [profile] = await db
		.select({ name: user.name, email: user.email, updatedAt: user.updatedAt })
		.from(user)
		.where(profileOwner(teacherId));
	if (!profile) error(404, 'Profil enseignant introuvable.');
	return { name: profile.name, email: profile.email, revision: profile.updatedAt.getTime() };
};

export const saveTeacherName = (
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	input: ProfileInput,
	expectedRevision?: number
) => {
	const parsed = profileSchema.safeParse(input);
	if (!parsed.success) error(422, 'Indiquez un nom de 1 à 100 caractères sur une ligne.');
	const { name } = parsed.data;
	return db.transaction(async (tx) => {
		const profile = await readTeacherProfile(tx, teacherId);
		if (profile.name === name) return { name, revision: profile.revision };
		if (expectedRevision !== undefined && profile.revision !== expectedRevision)
			error(409, 'Le nom du profil a changé. Relisez sa version actuelle.');
		const revision = Math.max(Date.now(), profile.revision + 1);
		const [saved] = await tx
			.update(user)
			.set({ name, updatedAt: new Date(revision) })
			.where(and(profileOwner(teacherId), eq(user.updatedAt, new Date(profile.revision))))
			.returning({ id: user.id });
		if (!saved) error(409, 'Le nom du profil a changé. Relisez sa version actuelle.');
		await recordTeacherActivity(tx, 'update_teacher_profile', { teacherId });
		return { name, revision };
	});
};
