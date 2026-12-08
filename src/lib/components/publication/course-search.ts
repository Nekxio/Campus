import type { CourseDestination } from '#lib/domain/course-reader-config.js';
import type { PublicationSnapshot } from '#lib/domain/publication.js';
import { normalizeSearch, searchTerms } from '#lib/teaching/workspace-search.js';

type CourseMatch = { title: string; kind: string; destination: CourseDestination; external?: string };
type CourseEntry = { match: CourseMatch; title: string; text: string };

export const courseSearchEntries = (snapshot: PublicationSnapshot): CourseEntry[] => {
	const entries: CourseEntry[] = [];
	const add = (title: string, kind: string, destination: CourseDestination, body = '', external?: string) => {
		const match = { title, kind, destination, ...(external && { external }) };
		entries.push({ match, title: normalizeSearch(title), text: normalizeSearch([title, kind, body].join(' ')) });
	};
	if (snapshot.objectives.length)
		add('Objectifs du cours', 'Objectifs', { tab: 'objectives' }, snapshot.objectives.join(' '));
	if (snapshot.studentContent.instructions || snapshot.studentContent.projectInstructions)
		add(
			'Consignes du cours',
			'Consignes',
			{ tab: 'dossiers' },
			[snapshot.studentContent.instructions, snapshot.studentContent.projectInstructions].join(' ')
		);
	for (const item of snapshot.studentContent.exercises)
		add(item.title, 'Exercice', { tab: 'supports', exercise: item.id }, item.instructions);
	for (const item of snapshot.studentContent.referenceDocuments ?? []) {
		if (item.status === 'published')
			add(
				item.title,
				'Document',
				{ tab: 'supports', document: item.id },
				item.sections.map((section) => section.markdown).join(' ')
			);
	}
	for (const item of snapshot.resources)
		add(
			item.label,
			item.kind === 'course' ? 'Support' : 'Ressource',
			{ tab: 'ressources' },
			snapshot.reader?.resourceDescriptions?.[item.id],
			item.url
		);
	for (const assessment of snapshot.rubric) {
		const dossier = snapshot.studentContent.dossiers?.find((item) => item.assessmentId === assessment.assessmentId);
		add(
			assessment.title,
			dossier ? 'Dossier' : 'Barème',
			{ tab: 'dossiers', ...(dossier && { dossier: dossier.assessmentId }) },
			[
				dossier?.subject,
				dossier?.instructions,
				dossier?.submission?.body,
				...assessment.groups.flatMap((group) => [group.title, ...group.lines.map((line) => line.label)])
			].join(' ')
		);
	}
	for (const item of snapshot.deadlines) {
		const dossier = snapshot.studentContent.dossiers?.find(({ assessmentId }) => assessmentId === item.assessmentId);
		add(
			item.label,
			'Échéance',
			{
				tab: 'dossiers',
				...(dossier ? { dossier: dossier.assessmentId, section: 'remise' } : { anchor: 'echeances' })
			},
			item.submissionInstructions
		);
	}
	for (const item of snapshot.lessonNotes) {
		if (item.recap || item.toDo || item.exerciseIds?.length)
			add(item.label, 'Séance', { tab: 'suivi', lesson: item.id }, [item.recap, item.toDo].join(' '));
	}
	if (snapshot.recap || snapshot.toDo)
		add('Vu en cours et à faire', 'Travail', { tab: 'suivi' }, [snapshot.recap, snapshot.toDo].join(' '));
	add('Quiz du cours', 'Quiz', { tab: 'quiz' });
	return entries;
};

export const matchCourseEntries = (entries: CourseEntry[], query: string): CourseMatch[] => {
	const terms = searchTerms(query);
	if (!terms.length) return [];
	return entries
		.filter((entry) => terms.every((term) => entry.text.includes(term)))
		.sort(
			(a, b) =>
				Number(terms.every((term) => b.title.includes(term))) - Number(terms.every((term) => a.title.includes(term))) ||
				a.match.title.localeCompare(b.match.title, 'fr')
		)
		.slice(0, 30)
		.map(({ match }) => match);
};
