import { expect, it } from 'vitest';
import { TeachingRequestError } from '../teaching/api.js';
import { courseErrorMessage } from './form-feedback.js';

it('adapts only the matching course action and keeps the original diagnostic', () => {
	const message = 'Ce module est déjà rattaché à cette classe.';
	const error = new TeachingRequestError(409, message, {}, true);
	expect(courseErrorMessage('attachModule', error)).toBe('Ce cours est déjà rattaché à cette classe.');
	expect(error.message).toBe(message);
	expect(courseErrorMessage('saveModule', error)).toBe(message);
	expect(courseErrorMessage('attachModule', new TeachingRequestError(422, message, {}, true))).toBe(message);
	expect(courseErrorMessage('attachModule', new TeachingRequestError(409, message))).toBe(message);
	const fieldError = new TeachingRequestError(409, message, { moduleId: 'Classe indisponible.' }, true);
	expect(courseErrorMessage('attachModule', fieldError)).toBe(message);
});

it('distinguishes publication from removal and preserves unknown 422 messages verbatim', () => {
	const message = 'Le contenu étudiant doit être corrigé dans le module avant publication.';
	const error = new TeachingRequestError(422, message, {}, true);
	for (const action of ['publish', 'saveModule', 'saveRubric'] as const) {
		expect(courseErrorMessage(action, error)).toBe(
			'Le contenu étudiant doit être corrigé dans le cours avant publication.'
		);
	}
	expect(courseErrorMessage('unpublish', error)).toBe(message);
	const unknown = new TeachingRequestError(422, message + ' Réessayez.', {}, true);
	expect(courseErrorMessage('publish', unknown)).toBe(unknown.message);
});
