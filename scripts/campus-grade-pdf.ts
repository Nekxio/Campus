import { readFile, writeFile } from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';
import { Transform } from 'node:stream';
import { z } from 'zod';
import { renderGradePdf } from '../src/lib/client/grade-pdf.js';
import { renderStudentGradePdf } from '../src/lib/client/student-grade-pdf.js';
import { finalGradeExportSchema } from '../src/lib/domain/grade-export.js';
import { studentGradeExportSchema } from '../src/lib/domain/student-export.js';
import { remoteMcpResponseBytes } from '../src/lib/mcp/limits.js';

const renderPdf = async () => {
	const [, , kind, path, ...extra] = process.argv;
	if ((kind !== 'class' && kind !== 'student') || !path?.endsWith('.pdf') || extra.length || process.stdin.isTTY) {
		process.stderr.write(
			'Usage: node --import=tsx scripts/campus-grade-pdf.ts <class|student> OUTPUT.pdf < export.json\n'
		);
		return 1;
	}
	try {
		let bytes = 0;
		const limited = new Transform({
			transform(chunk: Buffer, _encoding, done) {
				bytes += chunk.length;
				if (bytes > remoteMcpResponseBytes) done(new Error('Export too large.'));
				else done(null, chunk);
			}
		});
		const value: unknown = JSON.parse(
			new TextDecoder('utf-8', { fatal: true }).decode(await buffer(process.stdin.pipe(limited)))
		);
		const [regular, bold] = await Promise.all([
			readFile(new URL(import.meta.resolve('pdfmake/fonts/Roboto/Roboto-Regular.ttf'))),
			readFile(new URL(import.meta.resolve('pdfmake/fonts/Roboto/Roboto-Medium.ttf')))
		]);
		const fonts = { regular, bold };
		const chunks = await (kind === 'class'
			? renderGradePdf(z.strictObject({ document: finalGradeExportSchema }).parse(value).document, fonts)
			: renderStudentGradePdf(z.strictObject({ document: studentGradeExportSchema }).parse(value).document, fonts));
		await writeFile(path, Buffer.concat(chunks), { flag: 'wx', mode: 0o600 });
		return 0;
	} catch {
		process.stderr.write(
			'Impossible de créer le PDF. Vérifiez le contenu de l’export et choisissez un nouveau fichier .pdf.\n'
		);
		return 1;
	}
};

process.exitCode = await renderPdf();
