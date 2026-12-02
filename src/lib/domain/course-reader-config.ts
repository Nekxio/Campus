import type { publicationSections, PublicationSnapshot } from './publication.js';

export type CourseTab = (typeof publicationSections)[number]['id'] | 'objectives' | 'quiz';
export type DossierSection = 'consignes' | 'bareme' | 'remise' | 'fichiers';
export type CourseDestination = {
	tab: CourseTab;
	exercise?: string;
	document?: string;
	lesson?: string;
	dossier?: string;
	section?: DossierSection;
	anchor?: string;
};
export const canonicalCourseTab = (tab: string | null) => (tab === 'consignes' || tab === 'remise' ? 'dossiers' : tab);
export type CourseReference = {
	label: string;
	target: CourseDestination | { exerciseAnchor: string };
};

type Headings = Record<string, string>;
type DossierReference = {
	semester?: 'S1' | 'S2';
	headings?: Headings;
	introLinks?: CourseReference[];
	sectionLinks?: Record<string, CourseReference[]>;
	sectionDownloads?: Record<string, { filename: string; label: string }>;
};

export type CourseReaderReferences = {
	hiddenResourceIds?: readonly string[];
	moduleHeadings?: Headings;
	dossiers?: Record<string, DossierReference>;
	pdfTemplate?: string;
	assessmentNote?: { lessonId: string; text: string; anchor: string };
	watchResources?: { lessonId: string; anchor: string; title: string };
	resourceDescriptions?: Record<string, string>;
	exerciseLinks?: Record<string, CourseReference[]>;
	lessonLinks?: Record<string, CourseReference[]>;
};

const s1 = 'b9853eeb-a3a4-49e4-8c60-b15f81bc42be';
const s2 = '6a102ebd-eb91-4555-88ef-3eee15690252';
const watchLesson = 'd2e68628-166c-41ff-83fb-d6b523b0fc7a';
const openBrief: CourseReference = {
	label: 'Ouvrir le brief Pixel & Manette',
	target: { tab: 'dossiers', anchor: 'pixel-manette' }
};
const openS2: CourseReference = {
	label: 'Ouvrir le dossier S2',
	target: { tab: 'dossiers', dossier: s2, section: 'consignes' }
};

const professionalDevelopment = {
	hiddenResourceIds: ['ed07ddd1-dd13-48de-ab73-3c1f8e23cc67'],
	moduleHeadings: {
		'Remise sur Teams': 'remise-teams',
		'Mise en page': 'mise-en-page-du-pdf',
		'Mise en page du PDF': 'mise-en-page-du-pdf',
		'Évaluation de chaque semestre': 'evaluation-du-semestre',
		'Pixel & Manette · Commande du premier site de vente': 'pixel-manette',
		'Annexe 3 · Relevés de l’équipe de référence, vendredis 15 et 29 janvier 2027': 'pixel-manette-releves'
	},
	dossiers: {
		[s1]: { semester: 'S1' },
		[s2]: {
			semester: 'S2',
			headings: {
				'Demande de l’association': 'passerelle',
				'Demande de l’association Passerelle': 'passerelle',
				'Relevés du cas Passerelle': 'passerelle-releves'
			},
			introLinks: [
				{ label: 'Lire le brief Passerelle', target: { tab: 'dossiers', dossier: s2, anchor: 'passerelle' } },
				{
					label: 'Voir les relevés Passerelle',
					target: { tab: 'dossiers', dossier: s2, anchor: 'passerelle-releves' }
				}
			],
			sectionLinks: {
				'passerelle-releves': [
					{ label: 'Ouvrir l’atelier sur le filtre', target: { exerciseAnchor: 'passerelle-filtre' } }
				]
			},
			sectionDownloads: {
				'passerelle-releves': { filename: 'cas-portail-donnees.xlsx', label: 'Télécharger le classeur' }
			}
		}
	},
	pdfTemplate: '/documents/gabarit-dossier.docx',
	assessmentNote: {
		lessonId: 'f9e9b164-f2a9-4c24-978e-209499f49516',
		text: 'Le quiz 1 du 3 décembre remplacera ce résultat dans la note du semestre.',
		anchor: 'evaluation-du-semestre'
	},
	watchResources: { lessonId: watchLesson, anchor: 'veille', title: 'Veille' },
	exerciseLinks: {
		'472d0f61-fb02-4d67-b9a2-9269666bf126': [openBrief],
		'4958b30b-a73e-4196-8228-cc16b09c9560': [openBrief],
		'853cf5a6-355d-4724-a0f3-8cccd80418e5': [
			openBrief,
			{ label: 'Voir les relevés de suivi', target: { tab: 'dossiers', anchor: 'pixel-manette-releves' } }
		],
		'3970c815-635a-4389-a9f1-3843ccaa1f26': [
			{ label: 'Comparer les fiches', target: { tab: 'supports', exercise: '9c4d417f-98ac-4230-b42a-210cf2645b78' } }
		],
		'd84ee9b4-5076-4716-bff5-2a6112b29bec': [
			{ label: 'Ouvrir le dossier S1', target: { tab: 'dossiers', dossier: s1, section: 'consignes' } }
		],
		'53739053-8c70-4393-9e04-bdaf4db7ddab': [
			{ label: 'Voir les modalités de remise', target: { tab: 'dossiers', dossier: s2, section: 'remise' } }
		]
	},
	lessonLinks: {
		[watchLesson]: [{ label: 'Ouvrir les ressources de veille', target: { tab: 'ressources', anchor: 'veille' } }],
		'1a58ec27-2e87-4de6-ba25-93cbb8ca3c9e': [openS2],
		'9f0ac563-7671-4d43-8049-18f237fc0975': [openS2],
		'8f5f252d-4b9a-4a64-b210-744d600cf43a': [openS2]
	}
} satisfies CourseReaderReferences;

const references = new Map<string, CourseReaderReferences>([
	['c8a5f1a8-b4f1-431f-b048-2f581caf34a7', professionalDevelopment]
]);

export const courseReaderReferences = (publicId: string): CourseReaderReferences => references.get(publicId) ?? {};

export const visibleCourseSnapshot = (snapshot: PublicationSnapshot, publicId: string): PublicationSnapshot => {
	const hidden = new Set(courseReaderReferences(publicId).hiddenResourceIds);
	if (!snapshot.resources.some(({ id }) => hidden.has(id))) return snapshot;
	const visible = (id: string) => !hidden.has(id);
	return {
		...snapshot,
		resources: snapshot.resources.filter(({ id }) => visible(id)),
		studentContent: {
			...snapshot.studentContent,
			dossiers: snapshot.studentContent.dossiers?.map((dossier) => ({
				...dossier,
				resourceIds: dossier.resourceIds.filter(visible)
			})),
			exercises: snapshot.studentContent.exercises.map((exercise) => ({
				...exercise,
				resourceIds: exercise.resourceIds?.filter(visible)
			})),
			...(snapshot.studentContent.resourceGroups && {
				resourceGroups: snapshot.studentContent.resourceGroups.flatMap((group) => {
					const resourceIds = group.resourceIds.filter(visible);
					return resourceIds.length ? [{ ...group, resourceIds }] : [];
				})
			})
		}
	};
};
