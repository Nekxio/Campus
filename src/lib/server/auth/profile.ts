import type { RequestEvent } from '@sveltejs/kit';
import type { ProfileInput } from '#lib/domain/profile.js';
import { requireTeacher } from './access.js';
import { withPrivateClient } from './runtime.js';
import { createDatabase } from '../db/index.js';
import { saveTeacherName } from './profile-data.js';

export const updateTeacherProfile = async (input: ProfileInput, event: Pick<RequestEvent, 'locals'>) => {
	const teacher = requireTeacher(event.locals);
	const { name } = await withPrivateClient((client) => saveTeacherName(createDatabase(client), teacher.id, input));
	teacher.name = name;
	return { name };
};
