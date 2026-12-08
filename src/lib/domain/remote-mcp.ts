import { z } from 'zod';

export const mcpScopes = [
	'modules:read',
	'modules:create',
	'modules:update',
	'modules:rubric',
	'corrections:read',
	'corrections:propose',
	'quizzes:read',
	'quizzes:write',
	'roster:manage',
	'roster:update',
	'roster:delete',
	'grades:read',
	'grades:write',
	'publications:write',
	'publications:sync',
	'annual:read',
	'annual:write',
	'annual:purge',
	'calendar:read',
	'calendar:write',
	'quizzes:review',
	'offline_access',
	'quiz-rooms:read',
	'quiz-rooms:control',
	'oral:read',
	'oral:write',
	'account:profile:read',
	'account:profile:write',
	'account:passkeys:read',
	'account:passkeys:delete',
	'account:applications:read',
	'account:applications:revoke'
] as const;
export type McpScope = (typeof mcpScopes)[number];
export const isMcpScope = (value: string): value is McpScope => mcpScopes.some((scope) => scope === value);
export const isStudentDataScope = (scope: McpScope) =>
	scope.startsWith('roster:') ||
	scope.startsWith('corrections:') ||
	scope.startsWith('grades:') ||
	scope.startsWith('annual:') ||
	scope.startsWith('quiz-rooms:') ||
	scope.startsWith('oral:');
export const basicMcpScopes = ['modules:read'] as const;
export const defaultMcpScopes = (requested: readonly McpScope[], existing: readonly McpScope[] = []) => [
	...new Set(requested.filter((scope) => scope === 'modules:read' || existing.includes(scope)))
];

const scopeDependencies: Partial<Record<McpScope, readonly McpScope[]>> = {
	'publications:sync': ['modules:update'],
	'corrections:propose': ['corrections:read'],
	'quizzes:write': ['quizzes:read'],
	'quizzes:review': ['quizzes:read', 'quizzes:write'],
	'grades:write': ['grades:read'],
	'annual:write': ['annual:read'],
	'annual:purge': ['annual:read', 'annual:write'],
	'calendar:write': ['calendar:read'],
	'quiz-rooms:control': ['quiz-rooms:read'],
	'oral:write': ['oral:read'],
	'account:profile:write': ['account:profile:read'],
	'account:passkeys:delete': ['account:passkeys:read'],
	'account:applications:revoke': ['account:applications:read']
};
export const missingScopeDependencies = (selected: readonly McpScope[]) =>
	[...new Set(selected.flatMap((scope) => scopeDependencies[scope] ?? []))].filter(
		(scope) => !selected.includes(scope)
	);

export const adjustMcpScopes = (
	requested: readonly McpScope[],
	current: readonly McpScope[],
	scopes: readonly McpScope[],
	selected: boolean
) => {
	let next = new Set(current);
	if (selected) {
		for (const scope of scopes) next.add(scope);
		for (const scope of next)
			for (const dependency of scopeDependencies[scope] ?? []) if (requested.includes(dependency)) next.add(dependency);
	} else {
		for (const scope of scopes) if (scope !== 'modules:read') next.delete(scope);
		let incomplete = [...next].filter((scope) =>
			(scopeDependencies[scope] ?? []).some((dependency) => !next.has(dependency))
		);
		while (incomplete.length) {
			next = new Set([...next].filter((scope) => !incomplete.includes(scope)));
			incomplete = [...next].filter((scope) =>
				(scopeDependencies[scope] ?? []).some((dependency) => !next.has(dependency))
			);
		}
	}
	return requested.filter((scope) => next.has(scope));
};
const scopeGroups: { id: string; title: string; scopes: McpScope[] }[] = [
	{
		id: 'modules',
		title: 'Modules et barèmes',
		scopes: ['modules:read', 'modules:create', 'modules:update', 'modules:rubric']
	},
	{ id: 'quizzes', title: 'Quiz', scopes: ['quizzes:read', 'quizzes:write', 'quizzes:review'] },
	{
		id: 'roster',
		title: 'Classes et étudiants',
		scopes: ['roster:manage', 'roster:update', 'roster:delete']
	},
	{
		id: 'grading',
		title: 'Notes et corrections',
		scopes: ['grades:read', 'grades:write', 'corrections:read', 'corrections:propose']
	},
	{ id: 'publication', title: 'Partage étudiant', scopes: ['publications:write', 'publications:sync'] },
	{ id: 'annual', title: 'Années scolaires', scopes: ['annual:read', 'annual:write', 'annual:purge'] },
	{ id: 'calendar', title: 'Calendrier', scopes: ['calendar:read', 'calendar:write'] },
	{ id: 'quiz-rooms', title: 'Salles de quiz', scopes: ['quiz-rooms:read', 'quiz-rooms:control'] },
	{ id: 'oral', title: 'Soutenances', scopes: ['oral:read', 'oral:write'] },
	{
		id: 'account',
		title: 'Compte et applications',
		scopes: [
			'account:profile:read',
			'account:profile:write',
			'account:passkeys:read',
			'account:passkeys:delete',
			'account:applications:read',
			'account:applications:revoke'
		]
	},
	{ id: 'connection', title: 'Connexion', scopes: ['offline_access'] }
];
const scopeNotices: Partial<Record<McpScope, string>> = {
	'roster:delete': 'Suppression d’étudiants',
	'publications:write': 'Publication et dépublication',
	'annual:purge': 'Purge des données annuelles',
	'grades:write': 'Écriture de notes et décisions de correction',
	'quiz-rooms:control': 'Pilotage des salles en direct',
	'oral:write': 'Écriture des passages et des notes',
	'account:passkeys:delete': 'Suppression de clés d’accès',
	'account:applications:revoke': 'Révocation d’applications'
};
export const groupMcpScopes = (requested: readonly McpScope[]) =>
	scopeGroups.flatMap((group) => {
		const scopes = group.scopes.filter((scope) => requested.includes(scope));
		return scopes.length
			? [
					{
						...group,
						scopes,
						notice: scopes
							.map((scope) => scopeNotices[scope])
							.filter(Boolean)
							.join(' · ')
					}
				]
			: [];
	});
export const scopeDetails: Record<McpScope, { title: string; description: string }> = {
	'modules:read': {
		title: 'Lire mes modules et barèmes',
		description: 'Accès aux contenus et aux classes, sans étudiants ni notes.'
	},
	'modules:create': {
		title: 'Créer des brouillons',
		description: 'Les nouveaux modules restent à relire.'
	},
	'modules:update': {
		title: 'Modifier les brouillons',
		description: 'Les changements restent privés jusqu’à votre publication.'
	},
	'modules:rubric': {
		title: 'Modifier les barèmes',
		description: 'Les points déjà enregistrés sont conservés, même si un maximum change.'
	},
	'corrections:read': {
		title: 'Lire les corrections sélectionnées',
		description: 'Accès à la liste de la classe et aux résultats de l’étudiant sélectionné.'
	},
	'corrections:propose': {
		title: 'Proposer des corrections',
		description:
			'Les propositions restent privées. L’enseignant ou une application autorisée à écrire les notes peut les accepter ou les refuser.'
	},
	'quizzes:read': {
		title: 'Lire mes quiz',
		description: 'Accès aux questions, bonnes réponses, séances et lignes de barème, sans élèves ni notes.'
	},
	'quizzes:write': {
		title: 'Préparer mes quiz',
		description: 'Créer et modifier des quiz privés à relire, sans ouvrir de salle ni écrire de notes.'
	},
	'roster:manage': {
		title: 'Gérer mes classes et étudiants',
		description:
			'Lire une liste de classe, créer des classes et ajouter des étudiants. Aucun accès aux notes ni suppression.'
	},
	'roster:update': {
		title: 'Modifier les classes et étudiants',
		description: 'Renommer les classes et étudiants et rattacher ou copier des modules.'
	},
	'roster:delete': {
		title: 'Supprimer des étudiants',
		description: 'Supprimer un étudiant et ses données associées, avec confirmation explicite.'
	},
	'grades:read': {
		title: 'Lire les notes et exports',
		description: 'Lire les grilles complètes, commentaires, propositions et données des PDF finaux.'
	},
	'grades:write': {
		title: 'Enregistrer les notes et commentaires',
		description: 'Modifier les corrections enregistrées et décider des propositions privées.'
	},
	'publications:sync': {
		title: 'Actualiser les cours déjà partagés',
		description:
			'Une modification de contenu destinée aux étudiants peut devenir visible dès son enregistrement. L’ouverture ou le retrait du lien demande une autorisation distincte.'
	},
	'publications:write': {
		title: 'Publier et dépublier les modules',
		description: 'Appliquer une décision explicite après lecture de l’aperçu et des révisions.'
	},
	'annual:read': {
		title: 'Lire les dossiers annuels',
		description: 'Consulter les bilans, historiques et aperçus de clôture des années scolaires.'
	},
	'annual:write': {
		title: 'Archiver et rouvrir les années',
		description: 'Appliquer une décision sur le dossier annuel vérifié.'
	},
	'annual:purge': {
		title: 'Clôturer et purger une année',
		description:
			'Effacer les données annuelles après confirmation de l’année, des PDF conservés et du devenir de chaque module.'
	},
	'calendar:read': {
		title: 'Lire le calendrier pédagogique',
		description: 'Consulter les associations et événements du calendrier, sans son URL privée.'
	},
	'calendar:write': {
		title: 'Gérer le calendrier pédagogique',
		description: 'Prévisualiser, connecter, synchroniser ou déconnecter un calendrier externe.'
	},
	'quizzes:review': {
		title: 'Valider les quiz préparés',
		description: 'Enregistrer un quiz relu et lever son état à vérifier.'
	},
	'quiz-rooms:read': {
		title: 'Lire les salles de quiz',
		description: 'Voir les participants, leur progression et les candidats à une session supplémentaire.'
	},
	'quiz-rooms:control': {
		title: 'Piloter les salles de quiz',
		description:
			'Ouvrir, lancer et gérer les salles. Les commandes qui affectent les notes exigent aussi le droit de les écrire.'
	},
	'oral:read': {
		title: 'Lire les soutenances',
		description: 'Lire le planning, la liste des étudiants et les corrections des participants sélectionnés.'
	},
	'oral:write': {
		title: 'Enregistrer les soutenances',
		description: 'Enregistrer le planning, les points et les observations des passages.'
	},
	'account:profile:read': { title: 'Lire mon profil', description: 'Lire le nom et l’adresse du compte enseignant.' },
	'account:profile:write': {
		title: 'Modifier mon profil',
		description: 'Modifier le nom affiché du compte enseignant.'
	},
	'account:passkeys:read': {
		title: 'Lister mes clés d’accès',
		description: 'Voir le libellé et la date des clés enregistrées.'
	},
	'account:passkeys:delete': {
		title: 'Supprimer une clé d’accès',
		description: 'Retirer une clé précise après votre confirmation. La dernière clé reste obligatoire.'
	},
	'account:applications:read': {
		title: 'Lister mes applications',
		description: 'Lire les noms, droits et dates des autorisations, et ouvrir les réglages de connexion.'
	},
	'account:applications:revoke': {
		title: 'Révoquer une application',
		description: 'Mettre fin à l’accès d’une application précise après votre confirmation.'
	},
	offline_access: {
		title: 'Renouveler la connexion',
		description: 'Pendant votre session, sauf si vous choisissez de maintenir l’accès ci-dessous.'
	}
};
export const consentDecisionSchema = z
	.strictObject({
		oauthQuery: z.string().min(1).max(12000),
		accept: z.boolean(),
		persistent: z.boolean().optional(),
		allRequested: z.boolean().optional(),
		scopes: z.array(z.enum(mcpScopes)).min(1).max(mcpScopes.length)
	})
	.superRefine((value, context) => {
		if (value.accept && value.persistent && !value.allRequested && !value.scopes.includes('offline_access'))
			context.addIssue({
				code: 'custom',
				path: ['persistent'],
				message: 'Pour maintenir l’accès, autorisez le renouvellement de la connexion.'
			});
		const missing = missingScopeDependencies(value.scopes);
		if (value.accept && !value.allRequested && missing.length)
			context.addIssue({
				code: 'custom',
				path: ['scopes'],
				message:
					'Ajoutez les droits nécessaires : ' + missing.map((scope) => scopeDetails[scope].title).join(', ') + '.'
			});
	});
export type ConsentDecision = z.infer<typeof consentDecisionSchema>;
export const revokeConsentSchema = z.strictObject({
	id: z.string().min(1).max(128),
	reviewedVersion: z.string().min(1).max(1024)
});
export type RevokeConsent = z.infer<typeof revokeConsentSchema>;
