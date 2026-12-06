import { z } from 'zod';
import { idSchema } from '../../domain/contracts.js';
import { firstBlockingCorrection, gradeExportStatus } from '../../domain/grade-export.js';
import { gradingSelectionQuery } from '../../domain/grading-selection.js';
import { createDatabase, withReadTransactions, type Database } from '../db/index.js';
import { getGradeGrid, getStudentGradeExportData } from '../teaching/grading.js';
import { readGradeExportContext } from '../teaching/grade-export.js';

export const classGradeExportStatusSchema = z.strictObject({ contextId: idSchema });
export const studentGradeExportStatusSchema = classGradeExportStatusSchema.extend({ studentId: idSchema });

const describeExport = (source: Parameters<typeof gradeExportStatus>[0], editable: boolean) => {
	const { contextId } = source;
	const status = gradeExportStatus(source);
	const blocker = editable ? firstBlockingCorrection(source, status) : null;
	const correction =
		blocker && contextId
			? {
					...blocker,
					path: `/enseignant/notation/${contextId}/${blocker.studentId}?${gradingSelectionQuery({ assessmentId: blocker.assessmentId })}`
				}
			: null;
	return { ready: status.ready, reason: status.reason, correction };
};

export const getClassGradeExportStatus = (db: Pick<Database, '$client'>, contextId: string) =>
	createDatabase(withReadTransactions(db.$client)).transaction(async (tx) => {
		const { moduleId, editable } = await readGradeExportContext(tx, contextId);
		return describeExport(await getGradeGrid(tx, moduleId, contextId, true), editable);
	});

export const getStudentGradeExportStatus = (db: Pick<Database, '$client'>, contextId: string, studentId: string) =>
	createDatabase(withReadTransactions(db.$client)).transaction(async (tx) => {
		const source = await getStudentGradeExportData(tx, contextId, studentId);
		const { editable } = await readGradeExportContext(tx, contextId);
		return describeExport(source, editable);
	});
