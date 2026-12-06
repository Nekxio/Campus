import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { createDatabase, withReadTransactions, type Database } from '../db/index.js';
import { teachingContexts } from '../db/schema.js';
import { getGradeGrid, getStudentGradeExportData } from './grading.js';
import { gradeExportStatus, projectFinalGradeExport } from '../../domain/grade-export.js';
import { projectStudentGradeExport } from '../../domain/student-export.js';

export const getStudentGradeExport = (db: Pick<Database, '$client'>, contextId: string, studentId: string) =>
	createDatabase(withReadTransactions(db.$client)).transaction(async (tx) => {
		const data = await getStudentGradeExportData(tx, contextId, studentId);
		const document = projectStudentGradeExport(data, studentId);
		if (!document) error(409, 'Complétez les résultats requis de cet étudiant avant son PDF final.');
		return document;
	});

// A single snapshot prevents rubric, roster and scores from belonging to different saves.
export const getFinalGradeExport = (db: Pick<Database, '$client'>, contextId: string) =>
	createDatabase(withReadTransactions(db.$client)).transaction(async (tx) => {
		const [context] = await tx
			.select({ moduleId: teachingContexts.moduleId })
			.from(teachingContexts)
			.where(eq(teachingContexts.id, contextId));
		if (!context) error(404, 'Cette classe du module n’est plus disponible.');
		const grid = await getGradeGrid(tx, context.moduleId, contextId, true);
		const document = projectFinalGradeExport(grid, new Date());
		if (!document) error(409, gradeExportStatus(grid).reason);
		return document;
	});
