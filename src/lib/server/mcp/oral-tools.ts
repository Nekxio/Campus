import type { ApprovalGuard } from './confirmation.js';
import { affected, projectApprovalImpact } from './approval-impact.js';
import { z } from 'zod';
import { error } from '@sveltejs/kit';
import { idSchema } from '../../domain/contracts.js';
import {
	oralGradeCommandSchema,
	oralRefreshSchema,
	oralScheduleCommandSchema,
	oralWorkspaceDataSchema,
	type OralSession
} from '../../domain/oral-defense.js';
import { createDatabase, withReadTransactions, type Database } from '../db/index.js';
import { getOralWorkspace, saveOralPassage, saveOralSchedule } from '../teaching/oral-defense.js';

const oralTarget = z.strictObject({ contextId: idSchema, assessmentId: idSchema });
export const oralWorkspaceInput = oralTarget.extend({ studentIds: oralRefreshSchema.shape.studentIds.optional() });
export const oralPassageInput = oralTarget.extend({ command: oralGradeCommandSchema });
export const oralScheduleInput = oralTarget.extend({ command: oralScheduleCommandSchema });

type WorkspaceInput = z.infer<typeof oralWorkspaceInput>;
type PassageInput = z.infer<typeof oralPassageInput>;
type ScheduleInput = z.infer<typeof oralScheduleInput>;

const checkRevision = (actual: number, expected: number) => {
	if (actual !== expected) error(409, 'Les données de la soutenance ont changé. Relisez la version actuelle.');
};

export const oralOperations = (db: Database, teacherId: string) => {
	const readDb = createDatabase(withReadTransactions(db.$client));
	const getWorkspace = async (
		{ contextId, assessmentId, studentIds }: WorkspaceInput,
		store: Pick<Database, 'transaction'> = readDb
	) => oralWorkspaceDataSchema.parse(await getOralWorkspace(store, contextId, assessmentId, studentIds));
	const passageImpact = async (
		{ contextId, assessmentId, command }: PassageInput,
		store?: Pick<Database, 'transaction'>
	) => {
		const workspace = await getWorkspace(
			{
				contextId,
				assessmentId,
				studentIds: command.students.map(({ studentId }) => studentId)
			},
			store
		);
		checkRevision(workspace.contextRevision, command.contextRevision);
		checkRevision(workspace.rubricRevision, command.rubricRevision);
		const losses = workspace.participants.flatMap((participant, index) => {
			const change = command.students[index];
			checkRevision(participant.revision, change.expectedRevision);
			const emptied = new Set(change.scores.filter(({ points }) => points === null).map(({ lineId }) => lineId));
			const clearedScores = change.status.startsWith('absent_')
				? []
				: workspace.assessment.lines
						.filter(
							({ id }) =>
								emptied.has(id) && participant.scores.some(({ lineId, points }) => lineId === id && points !== null)
						)
						.map(({ id, label }) => ({ id, label }));
			const clearedObservation = Boolean(participant.observation.trim()) && change.observation?.trim() === '';
			return clearedScores.length || clearedObservation
				? [{ studentId: participant.id, name: participant.name, clearedScores, clearedObservation }]
				: [];
		});
		return { workspace, losses };
	};
	const scheduleImpact = async (
		{ contextId, assessmentId, command }: ScheduleInput,
		store?: Pick<Database, 'transaction'>
	) => {
		const workspace = await getWorkspace({ contextId, assessmentId }, store);
		checkRevision(workspace.contextRevision, command.contextRevision);
		checkRevision(workspace.schedule.revision, command.expectedRevision);
		const names = new Map(workspace.roster.map(({ id, name }) => [id, name]));
		const sessions = new Set(command.sessions.map(({ id }) => id));
		const slots = new Map(command.sessions.flatMap(({ slots }) => slots.map((slot) => [slot.id, slot] as const)));
		const losses = workspace.schedule.sessions.flatMap((session: OralSession) => {
			const removedSession = !sessions.has(session.id);
			const affectedSlots = session.slots.flatMap((slot, position) => {
				const next = slots.get(slot.id);
				const removedSlot = !next;
				const students = slot.studentIds
					.filter((id) => !next?.studentIds.includes(id))
					.map((id) => ({ id, name: names.get(id)! }));
				return removedSlot || students.length
					? [{ slotId: slot.id, position: position + 1, kind: slot.kind, removedSlot, students }]
					: [];
			});
			return removedSession || affectedSlots.length
				? [{ sessionId: session.id, startsAt: session.startsAt, removedSession, slots: affectedSlots }]
				: [];
		});
		return { workspace, losses };
	};

	const subject = (workspace: Awaited<ReturnType<typeof getWorkspace>>) => ({
		id: workspace.assessment.id,
		name: workspace.assessment.title + ' · ' + workspace.className
	});
	return {
		getWorkspace,
		reviewPassageImpact: async (input: PassageInput) => (await passageImpact(input)).losses,
		reviewScheduleImpact: async (input: ScheduleInput) => (await scheduleImpact(input)).losses,
		savePassage: (input: PassageInput, guard?: ApprovalGuard) =>
			saveOralPassage(
				db,
				teacherId,
				input.contextId,
				input.assessmentId,
				input.command,
				guard && {
					guard,
					project: async (tx) => {
						const { workspace, losses } = await passageImpact(input, tx);
						return projectApprovalImpact({
							operation: 'oral-passage',
							subject: subject(workspace),
							command: input,
							question: 'l’effacement des éléments de soutenance',
							evidence: workspace.participants,
							items: losses.flatMap(({ studentId, name, clearedScores, clearedObservation }) => [
								...clearedScores.map(({ id, label }) =>
									affected('score', studentId + '/' + id, name + ' · ' + label, 'points enregistrés effacés')
								),
								...(clearedObservation ? [affected('observation', studentId, name, 'observation effacée')] : [])
							])
						});
					}
				}
			),
		saveSchedule: (input: ScheduleInput, guard?: ApprovalGuard) =>
			saveOralSchedule(
				db,
				teacherId,
				input.contextId,
				input.assessmentId,
				input.command,
				guard && {
					guard,
					project: async (tx) => {
						const { workspace, losses } = await scheduleImpact(input, tx);
						return projectApprovalImpact({
							operation: 'oral-schedule',
							subject: subject(workspace),
							command: input,
							question: 'la suppression d’éléments du planning de soutenance',
							evidence: workspace.schedule,
							items: losses.flatMap(({ sessionId, startsAt, removedSession, slots }) => [
								...(removedSession ? [affected('session', sessionId, startsAt, 'séance supprimée')] : []),
								...slots.flatMap(({ slotId, position, removedSlot, students }) => [
									...(removedSlot
										? [affected('slot', slotId, startsAt + ' · créneau ' + position, 'créneau supprimé')]
										: []),
									...students.map(({ id, name }) =>
										affected('participant', id, name, 'affectation retirée du créneau ' + position + ' · ' + startsAt)
									)
								])
							])
						});
					}
				}
			)
	};
};
