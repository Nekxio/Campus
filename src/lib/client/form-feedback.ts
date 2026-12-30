import { tick } from 'svelte';
import type { TeachingRequestError } from '#lib/teaching/api.js';

export function courseErrorMessage(
	action: 'attachModule' | 'createModule' | 'saveModule' | 'saveRubric' | 'publish' | 'unpublish',
	error: TeachingRequestError
) {
	const { message, status, fields, decodedServerError } = error;
	if (!decodedServerError || Object.keys(fields).length) return message;
	if (action === 'attachModule' && status === 409) {
		if (message === 'Ce module est déjà rattaché à cette classe.') return 'Ce cours est déjà rattaché à cette classe.';
		if (message === 'Ce module possède encore une classe active.') return 'Ce cours possède encore une classe active.';
	}
	if (status !== 422) return message;
	// Attaching a course from another class creates an independent copy.
	if (action === 'createModule' || action === 'saveModule' || action === 'attachModule') {
		if (message === 'Rattachez chaque dossier à une évaluation active hors quiz de ce module.')
			return 'Rattachez chaque dossier à une évaluation active hors quiz de ce cours.';
		if (message === 'Les références du lecteur doivent appartenir à ce module.')
			return 'Les références du lecteur doivent appartenir à ce cours.';
	}
	if (
		(action === 'saveModule' || action === 'saveRubric' || action === 'publish') &&
		message === 'Le contenu étudiant doit être corrigé dans le module avant publication.'
	)
		return 'Le contenu étudiant doit être corrigé dans le cours avant publication.';
	return message;
}

export const focusFirstInvalidField = async (form: HTMLFormElement): Promise<void> => {
	await tick();
	// form.elements includes controls associated through a form attribute outside the form.
	for (const control of form.elements) {
		if (
			!(control instanceof HTMLElement) ||
			control.getAttribute('aria-invalid') !== 'true' ||
			control.matches(':disabled, input[type="hidden"]') ||
			control.closest('[hidden], [inert]')
		) {
			continue;
		}
		let details = control.closest('details');
		while (details) {
			details.open = true;
			details = details.parentElement?.closest('details') ?? null;
		}
		await tick();
		if (!control.getClientRects().length) continue;
		control.focus();
		return;
	}
};
