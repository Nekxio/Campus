import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { createDatabase, withReadTransactions, type Database } from '../db/index.js';
import { academicYears, teachingContexts } from '../db/schema.js';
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
export const readGradeExportContext = async (tx: Pick<Database, 'select'>, contextId: string) => {
	const [context] = await tx
		.select({
			moduleId: teachingContexts.moduleId,
			archivedAt: teachingContexts.archivedAt,
			yearArchivedAt: academicYears.archivedAt,
			yearPurgedAt: academicYears.purgedAt
		})
		.from(teachingContexts)
		.leftJoin(academicYears, eq(academicYears.academicYear, teachingContexts.academicYear))
		.where(eq(teachingContexts.id, contextId));
	if (!context) error(404, 'Cette classe du module n’est plus disponible.');
	return {
		moduleId: context.moduleId,
		editable: !context.archivedAt && !context.yearArchivedAt && !context.yearPurgedAt
	};
};

export const getFinalGradeExport = (db: Pick<Database, '$client'>, contextId: string) =>
	createDatabase(withReadTransactions(db.$client)).transaction(async (tx) => {
		const { moduleId } = await readGradeExportContext(tx, contextId);
		const grid = await getGradeGrid(tx, moduleId, contextId, true, false);
		const document = projectFinalGradeExport(grid, new Date());
		if (!document) error(409, gradeExportStatus(grid).reason);
		return document;
	});
