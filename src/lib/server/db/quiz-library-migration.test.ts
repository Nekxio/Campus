import { createClient } from '@libsql/client';
import { mkdtempDisposable, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

const seed = `
	INSERT INTO user(id,name,email) VALUES ('teacher','Teacher Demo','teacher@example.test');
	INSERT INTO class(id,name,academic_year,created_at) VALUES ('class','Fictional','2025-2026',1);
	INSERT INTO student(id,class_id,name) VALUES ('student','class','Fictional student');
	INSERT INTO module(id,title,preparation,created_at) VALUES ('course','Fictional course','{}',1);
	INSERT INTO teaching_context(id,module_id,class_id,class_name,academic_year,preparation,created_at)
		VALUES ('context','course','class','Fictional','2025-2026','{}',1);
	INSERT INTO lesson(id,context_id,title,starts_at,ends_at) VALUES ('lesson','context','Fictional lesson',1,2);
	INSERT INTO assessment(id,module_id,title,kind) VALUES ('section','course','Quiz','quiz');
	INSERT INTO rubric_group(id,assessment_id,title) VALUES ('group','section','Quizzes');
	INSERT INTO rubric_line(id,assessment_id,group_id,label,max_points) VALUES ('line','section','group','Fictional quiz',1);
	INSERT INTO correction(id,context_id,module_id,student_id,assessment_id) VALUES ('correction','context','course','student','section');
	INSERT INTO quiz_draft(id,module_id,context_id,lesson_id,assessment_id,line_id,content,revision,needs_review,created_at,archived)
		VALUES ('quiz','course','context','lesson','section','line','{"title":"Fictional quiz"}',4,1,1,1);
	INSERT INTO quiz_draft_receipt(id,teacher_id,request_id,quiz_id,fingerprint,receipt,created_at)
		VALUES ('receipt','teacher','request','quiz','fingerprint','{}',1);
	INSERT INTO quiz_run(id,quiz_id,context_id,teacher_id,status,created_at,quiz_revision,opening_fingerprint,shuffle_seed,grade_baselines)
		VALUES ('room','quiz','context','teacher','closed',1,4,'fingerprint','seed','[]');
	INSERT INTO quiz_run(id,quiz_id,context_id,teacher_id,status,source_run_id,created_at)
		VALUES ('retake','quiz','context','teacher','lobby','room',2);
	INSERT INTO quiz_grade_report(id,quiz_id,run_id,context_id,student_id,correction_id,line_id,points,source,correction_revision,created_at)
		VALUES ('report','quiz','room','context','student','correction','line',0,'absence',1,1);
`;

it.each(['SQLite', 'libSQL'])('preserves linked quiz drafts, rooms, reports and constraints on %s', async (engine) => {
	await using dir = await mkdtempDisposable(join(tmpdir(), 'campus-quiz-upgrade-'));
	const path = join(dir.path, 'fictional.sqlite');
	const initial = new DatabaseSync(path);
	const journal: { entries: { idx: number; tag: string }[] } = JSON.parse(
		await readFile('drizzle/meta/_journal.json', 'utf8')
	);
	for (const { tag } of journal.entries.filter(({ idx }) => idx < 25)) {
		initial.exec(await readFile('drizzle/' + tag + '.sql', 'utf8'));
	}
	initial.exec('PRAGMA foreign_keys = ON');
	initial.exec(seed);
	initial.close();

	const sqlite = engine === 'SQLite' ? new DatabaseSync(path) : null;
	const libsql = engine === 'libSQL' ? createClient({ url: pathToFileURL(path).href }) : null;
	const rows = async (sql: string) => (sqlite ? sqlite.prepare(sql).all() : (await libsql!.execute(sql)).rows);
	const execute = async (sql: string) => (sqlite ? sqlite.exec(sql) : libsql!.execute(sql));
	const snapshot = () =>
		Promise.all(
			['quiz_draft', 'quiz_run', 'quiz_draft_receipt', 'quiz_grade_report'].map((table) =>
				rows('SELECT * FROM ' + table + ' ORDER BY id')
			)
		);
	try {
		const before = await snapshot();
		expect(await rows('PRAGMA foreign_key_check')).toEqual([]);
		const migration = await readFile('drizzle/0025_quiz_library.sql', 'utf8');
		if (sqlite) sqlite.exec(migration);
		else await libsql!.migrate(migration.split('--> statement-breakpoint'));
		expect(await snapshot()).toEqual(before);
		expect(await rows('PRAGMA foreign_key_check')).toEqual([]);
		expect(await rows('PRAGMA foreign_keys')).toMatchObject([{ foreign_keys: 1 }]);
		const draft = (id: string, assessment: string, line: string) =>
			"INSERT INTO quiz_draft(id,module_id,context_id,assessment_id,line_id,content,created_at) VALUES ('" +
			id +
			"','course','context'," +
			assessment +
			',' +
			line +
			",'{}',1)";
		await execute(draft('unbound', 'NULL', 'NULL'));
		await execute(draft('also-unbound', 'NULL', 'NULL'));
		await expect(execute(draft('incomplete', "'section'", 'NULL'))).rejects.toThrow(/check/i);
		await expect(execute(draft('incomplete', 'NULL', "'line'"))).rejects.toThrow(/check/i);
		await expect(execute(draft('duplicate', "'section'", "'line'"))).rejects.toThrow(/unique/i);
		await expect(execute(draft('foreign', "'section'", "'missing'"))).rejects.toThrow(/foreign key/i);
		await expect(execute("UPDATE quiz_run SET quiz_id='missing' WHERE id='room'")).rejects.toThrow(/foreign key/i);
	} finally {
		sqlite?.close();
		libsql?.close();
	}
});
