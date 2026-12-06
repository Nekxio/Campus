export const teacherActivityLabels = {
	update_teacher_profile: 'Modification du profil',
	delete_teacher_passkey: 'Suppression d’une clé d’accès',
	revoke_teacher_application: 'Révocation d’une application',
	create_class: 'Création d’une classe',
	update_class: 'Modification d’une classe',
	add_class_students: 'Ajout d’étudiants',
	update_student: 'Modification d’un étudiant',
	delete_student: 'Effacement individuel',
	attach_module: 'Rattachement d’un module',
	create_module_draft: 'Création d’un module',
	update_module_draft: 'Modification d’un module',
	patch_module_draft: 'Modification ciblée d’un module',
	save_rubric: 'Enregistrement d’un barème',
	save_correction: 'Enregistrement d’une correction',
	save_semester_comment: 'Enregistrement d’un commentaire',
	propose_correction: 'Dépôt d’une proposition de correction',
	decide_correction_proposal: 'Décision sur une proposition de correction',
	save_oral_passage: 'Enregistrement d’un passage de soutenance',
	save_oral_schedule: 'Enregistrement d’un planning de soutenance',
	decide_publication: 'Décision de publication',
	decide_annual_year: 'Décision sur une année scolaire',
	calendar_command: 'Modification du calendrier',
	create_quiz_draft: 'Création d’un quiz',
	patch_quiz_draft: 'Modification d’un brouillon de quiz',
	save_quiz_draft: 'Enregistrement d’un quiz',
	set_quiz_archive: 'Archivage ou restauration d’un quiz',
	open_quiz_room: 'Ouverture d’une salle de quiz',
	command_quiz_room: 'Pilotage d’une salle de quiz'
} as const;

export type TeacherActivityAction = keyof typeof teacherActivityLabels;
export const teacherActivityOrigins = ['teacher', 'oauth', 'key'] as const;
export const teacherActivityOutcomes = ['succeeded', 'cleanup_pending'] as const;
