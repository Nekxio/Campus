import type { Client } from '@libsql/client/web';

export const revokeTeacherAccess = async (client: Client, email: string) => {
	const teacher = "SELECT id FROM user WHERE email = ? AND role = 'teacher'";
	const args = [email.trim().toLowerCase()];
	await client.batch(
		[
			{
				sql: `DELETE FROM verification WHERE json_valid(value) AND (
					(identifier LIKE 'coursely-invite:%' AND json_extract(value, '$.id') IN (${teacher})) OR
					(json_extract(value, '$.type') = 'authorization_code' AND json_extract(value, '$.userId') IN (${teacher}))
				)`,
				args: [...args, ...args]
			},
			{ sql: `DELETE FROM oauth_access_token WHERE user_id IN (${teacher})`, args },
			{ sql: `DELETE FROM oauth_refresh_token WHERE user_id IN (${teacher})`, args },
			{ sql: `DELETE FROM oauth_consent WHERE user_id IN (${teacher})`, args },
			{ sql: `DELETE FROM apikey WHERE reference_id IN (${teacher})`, args },
			{ sql: `DELETE FROM account WHERE user_id IN (${teacher})`, args },
			{ sql: `DELETE FROM session WHERE user_id IN (${teacher})`, args },
			{ sql: `DELETE FROM passkey WHERE user_id IN (${teacher})`, args }
		],
		'write'
	);
};
