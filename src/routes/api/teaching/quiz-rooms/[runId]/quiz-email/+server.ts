import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { quizEmailInvitationSelection } from '#lib/domain/quiz-email.js';
import { requireTeacher } from '#lib/server/auth/access.js';
import { quizTeacherRead, quizTeacherWrite } from '#lib/server/quizzes/http.js';
import { queueQuizEmails, readQuizEmailRoom, type QuizEmailQueueBindings } from '#lib/server/quiz-email/delivery.js';

export const GET = quizTeacherRead((db, event) =>
	readQuizEmailRoom(db, env as QuizEmailQueueBindings, event.params.runId!, requireTeacher(event.locals).id)
);
export const POST = quizTeacherWrite(
	z.strictObject({
		students: z
			.array(quizEmailInvitationSelection)
			.min(1)
			.max(200)
			.refine((students) => new Set(students.map(({ studentId }) => studentId)).size === students.length)
	}),
	(db, event, input) =>
		queueQuizEmails(
			db,
			env as QuizEmailQueueBindings,
			event.params.runId!,
			requireTeacher(event.locals).id,
			input.students
		)
);
