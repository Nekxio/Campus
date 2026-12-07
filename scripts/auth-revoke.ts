import { revokeTeacherAccess } from '../src/lib/server/auth/revoke.js';
import { operatorClient } from './operator-client.js';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw new Error('Usage: pnpm auth:revoke <email>');
const client = operatorClient();
try {
	await revokeTeacherAccess(client, email);
	console.log(
		'Teacher credentials and delegated access revoked if present. The teacher identity and teaching records were preserved.'
	);
} finally {
	client.close();
}
