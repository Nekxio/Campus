import type { PublicationSnapshot } from './publication.js';

const labels: Record<string, string> = {
	title: 'Titre',
	description: 'Description',
	objectives: 'Objectifs',
	resources: 'Liens et supports',
	reader: 'Renvois du lecteur',
	exerciseLinks: 'Renvois des exercices',
	lessonLinks: 'Renvois des séances',
	moduleHeadings: 'Titres du cours',
	resourceDescriptions: 'Descriptions des ressources',
	watchResources: 'Veille',
	assessmentNote: 'Note sur les évaluations',
	pdfTemplate: 'Gabarit',
	headings: 'Titres',
	dossiers: 'Dossiers',
	introLinks: 'Liens d’introduction',
	sectionLinks: 'Renvois de section',
	sectionDownloads: 'Téléchargements',
	studentContent: 'Contenus étudiants',
	exercises: 'Exercices',
	practice: 'Entraînement public',
	prompt: 'Question',
	answer: 'Bonne réponse',
	alternatives: 'Autres choix',
	explanation: 'Explication',
	assignmentUrl: 'Lien de dépôt',
	instructionsSupplement: 'Précisions sur les critères',
	referenceDocuments: 'Documents de référence',
	exerciseIds: 'Exercices associés',
	resourceIds: 'Ressources associées',
	instructions: 'Consignes',
	projectInstructions: 'Consignes du projet',
	dossierGuidance: 'Guide des dossiers',
	resourceGroups: 'Groupes de ressources',
	groups: 'Groupes',
	lines: 'Critères',
	rubric: 'Grille vierge',
	deadlines: 'Échéances',
	dueAt: 'À remettre le',
	lessonNotes: 'Séances',
	recap: 'Récapitulatif',
	toDo: 'Travail à faire',
	label: 'Libellé',
	target: 'Destination',
	anchor: 'Ancre',
	tab: 'Onglet',
	exercise: 'Exercice',
	lesson: 'Séance',
	dossier: 'Dossier',
	document: 'Document',
	section: 'Section',
	url: 'Adresse',
	body: 'Contenu',
	content: 'Contenu',
	correction: 'Corrigé',
	kind: 'Type',
	semester: 'Semestre',
	startsAt: 'Début',
	endsAt: 'Fin',
	maxPoints: 'Points possibles',
	summary: 'Résumé',
	assessmentId: 'Évaluation',
	submission: 'Remise',
	assessmentIds: 'Évaluations',
	documentId: 'Document',
	academicYear: 'Année scolaire',
	className: 'Classe'
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === 'object' && !Array.isArray(value);
const textField = (row: unknown, fields: string[]) =>
	isRecord(row)
		? fields.map((key) => row[key]).find((value): value is string => typeof value === 'string' && !!value)
		: undefined;
const itemKey = (row: unknown) => textField(row, ['id', 'assessmentId', 'label', 'title']);
const itemName = (row: unknown) => textField(row, ['title', 'label', 'name']);

export type PublicationDifference = { path: string; before: string; after: string };
export const comparePublicCourses = (
	before: PublicationSnapshot,
	after: PublicationSnapshot
): PublicationDifference[] => {
	const names = new Map<string, string>();
	const collect = (value: unknown) => {
		if (Array.isArray(value)) {
			value.forEach(collect);
			return;
		}
		if (!isRecord(value)) return;
		const id = itemKey(value);
		const name = itemName(value);
		if (id && name) names.set(id, name);
		Object.values(value).forEach(collect);
	};
	collect(before);
	collect(after);
	const describe = (value: unknown): string => {
		if (value === undefined || value === null || value === '') return '—';
		if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
		const string = String(value);
		return names.get(string) ?? string;
	};
	const changes: PublicationDifference[] = [];
	const walk = (oldValue: unknown, newValue: unknown, path: string[]) => {
		if (oldValue === newValue) return;
		if ((isRecord(oldValue) || oldValue === undefined) && (isRecord(newValue) || newValue === undefined)) {
			const left = isRecord(oldValue) ? oldValue : {};
			const right = isRecord(newValue) ? newValue : {};
			for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
				if (key !== 'id' && key !== 'version')
					walk(left[key], right[key], [...path, labels[key] ?? names.get(key) ?? key]);
			}
			return;
		}
		if ((Array.isArray(oldValue) || oldValue === undefined) && (Array.isArray(newValue) || newValue === undefined)) {
			const left: unknown[] = Array.isArray(oldValue) ? oldValue : [];
			const right: unknown[] = Array.isArray(newValue) ? newValue : [];
			const keys = (rows: unknown[]) => rows.map((row, index) => itemKey(row) ?? String(index));
			const previous = keys(left);
			const current = keys(right);
			const unique = new Set(previous).size === left.length && new Set(current).size === right.length;
			if (!unique) {
				for (let i = 0; i < Math.max(left.length, right.length); i++) walk(left[i], right[i], [...path, String(i + 1)]);
				return;
			}
			const retained = previous.filter((key) => current.includes(key));
			const nextOrder = current.filter((key) => previous.includes(key));
			const titleOf = (key: string) =>
				itemName(right[current.indexOf(key)]) ??
				itemName(left[previous.indexOf(key)]) ??
				names.get(key) ??
				(Number.isInteger(Number(key)) ? String(Number(key) + 1) : key);
			if (retained.some((key, i) => key !== nextOrder[i]))
				changes.push({
					path: [...path, 'Ordre'].join(' › '),
					before: retained.map(titleOf).join(' → '),
					after: nextOrder.map(titleOf).join(' → ')
				});
			for (const key of new Set([...previous, ...current]))
				walk(left[previous.indexOf(key)], right[current.indexOf(key)], [...path, titleOf(key)]);
			return;
		}
		changes.push({ path: path.join(' › '), before: describe(oldValue), after: describe(newValue) });
	};
	walk(before, after, []);
	return changes;
};
