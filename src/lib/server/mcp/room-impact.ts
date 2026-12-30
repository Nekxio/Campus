import {
	quizSessionCommandSchema,
	reviewedQuizDecisions,
	type QuizSessionCommand,
	type QuizTeacherProjection
} from '../../domain/quiz-session.js';
import { rosterHomonymNames, rosterNameKey, studentRosterMarker } from '../../domain/roster-import.js';
import { affected, byImpactId, projectApprovalImpact, staleImpact } from './approval-impact.js';

// Invoke on the authoritative, time-adjusted room projection inside serialized command execution.
export const reviewQuizRoomCommand = (state: QuizTeacherProjection, value: QuizSessionCommand) => {
	const command = quizSessionCommandSchema.parse(value);
	const subject = { id: state.id, name: state.title };
	const homonyms = rosterHomonymNames(state.participants.map(({ name }) => name));
	const label = ({ id, name }: { id: string; name: string }) =>
		homonyms.has(rosterNameKey(name)) ? `${name}, repère ${studentRosterMarker(id)}` : name;
	const room = { status: state.status, revision: state.revision, startedAt: state.startedAt, closedAt: state.closedAt };
	if (command.type === 'close') {
		if (room.status === 'closed') return null;
		if (room.status !== 'running') return staleImpact();
		const decisions = reviewedQuizDecisions(state, command.review);
		if (!decisions) return staleImpact();
		const participants = byImpactId(state.participants);
		return projectApprovalImpact({
			operation: 'quiz-room-close',
			subject,
			question: 'la clôture de la salle',
			command,
			evidence: { room, participants },
			items: [
				affected('quiz-room', state.id, state.title, 'salle clôturée et transfert des résultats déclenché'),
				...participants.flatMap((participant) => {
					const decision = decisions.get(participant.id);
					if (decision === 'defer' || decision === 'blank')
						return [
							affected(
								'quiz-room-participant',
								participant.id,
								label(participant),
								decision === 'defer' ? 'passage reporté sans nouvelle note ni corrigé' : 'copie vide notée zéro'
							)
						];
					if (participant.status === 'active')
						return [
							affected(
								'quiz-room-participant',
								participant.id,
								label(participant),
								'tentative en cours terminée avec ses réponses enregistrées'
							)
						];
					if (participant.startedAt === null)
						return [
							affected(
								'quiz-room-participant',
								participant.id,
								label(participant),
								'absence enregistrée avec zéro pour cette tentative'
							)
						];
					return [];
				})
			]
		});
	}
	if (command.type !== 'remove_lobby' && command.type !== 'remove_expected' && command.type !== 'interrupt')
		return null;
	const target = state.participants.find(({ id }) => id === command.participantId);
	if (!target || room.status === 'closed') return staleImpact();
	const action =
		command.type === 'remove_lobby'
			? { question: 'le retrait de l’accès de cet étudiant', consequence: 'accès en attente révoqué, place conservée' }
			: command.type === 'remove_expected'
				? {
						question: 'le retrait de cet étudiant de la salle',
						consequence: 'accès révoqué et tentative exclue des résultats de la salle, données déjà saisies conservées'
					}
				: {
						question: 'l’interruption de cette tentative',
						consequence: 'tentative interrompue et résultat de la tentative fixé à zéro'
					};
	if (
		command.type === 'remove_lobby'
			? !['lobby', 'awaiting_admission'].includes(target.status)
			: room.status !== 'running'
	)
		return staleImpact();
	if (command.type === 'interrupt' && target.startedAt === null) return staleImpact();
	if (command.type === 'interrupt' && target.status === 'interrupted' && target.points === 0) return null;
	return projectApprovalImpact({
		operation: `quiz-room-${command.type}`,
		subject,
		question: action.question,
		command,
		evidence: { room, target },
		items: [affected('quiz-room-participant', target.id, label(target), action.consequence)]
	});
};
