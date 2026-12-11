import { quizTeacherRead } from '#lib/server/quizzes/http.js';
import { teachingId } from '#lib/server/teaching/http.js';
import { quizEmailProof } from '#lib/server/quiz-email/consent.js';

export const GET = quizTeacherRead((db, event) => quizEmailProof(db, teachingId(event.params.classId)));
