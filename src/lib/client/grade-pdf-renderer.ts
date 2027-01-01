import PDFDocument from 'pdfkit';

export type GradePdfFonts = { regular: string | Uint8Array; bold: string | Uint8Array };

export class GradePdf {
	readonly #pdf: PDFKit.PDFDocument;
	readonly #structure: ReturnType<PDFKit.PDFDocument['struct']>;
	readonly #margin: number;
	readonly #header?: string;

	constructor(fonts: GradePdfFonts, title: string, header?: string) {
		this.#margin = header ? 32 : 36;
		this.#header = header;
		this.#pdf = new PDFDocument({
			size: 'A4',
			layout: header ? 'landscape' : 'portrait',
			margins: { top: header ? 40 : 36, bottom: 40, left: this.#margin, right: this.#margin },
			pdfVersion: '1.7',
			tagged: true,
			lang: 'fr-FR',
			displayTitle: true,
			bufferPages: true,
			autoFirstPage: false,
			// Use only the embedded Roboto faces in the browser and the CLI.
			font: '',
			info: { Title: title, Creator: 'Campus' }
		});
		this.#pdf.registerFont('Regular', fonts.regular).registerFont('Bold', fonts.bold);
		this.#structure = this.#pdf.struct('Document');
		this.#pdf.addStructure(this.#structure);
		this.newPage();
	}

	newPage() {
		this.#pdf.addPage();
	}

	text(text: string, tag: 'H1' | 'H2' | 'H3' | 'H4' | 'P', size: number, after: number, bold = tag !== 'P') {
		const pdf = this.#pdf;
		pdf.font(bold ? 'Bold' : 'Regular', size).fillColor('#171717');
		pdf.text(text, { structParent: this.#structure, structType: tag });
		pdf.y += after;
	}

	table(headers: string[], rows: string[][], columns: number[], padding: number) {
		const pdf = this.#pdf;
		const availableWidth = pdf.page.width - 2 * this.#margin;
		const flexibleWidth =
			(availableWidth - columns.reduce((sum, width) => sum + width, 0)) / columns.filter((width) => width === 0).length;
		const widths = columns.map((width) => width || flexibleWidth);
		const heightOf = (values: string[], heading: boolean) => {
			pdf.font(heading ? 'Bold' : 'Regular', 10);
			return (
				2 * padding +
				Math.max(...values.map((value, i) => pdf.heightOfString(value, { width: widths[i] - 2 * padding })))
			);
		};
		const headerHeight = heightOf(headers, true);
		const rowHeights = rows.map((row) => heightOf(row, false));
		let table = pdf.struct('Table');
		const paintRow = (values: string[], height: number, heading: boolean) => {
			const top = pdf.y;
			pdf.markContent('Artifact', { type: 'Layout' });
			if (heading) pdf.rect(this.#margin, top, availableWidth, height).fill('#f5f5f5');
			pdf
				.moveTo(this.#margin, top + height)
				.lineTo(this.#margin + availableWidth, top + height)
				.lineWidth(0.5)
				.stroke('#d4d4d4');
			pdf.endMarkedContent();
			const row = pdf.struct('TR');
			table.add(row);
			pdf.font(heading ? 'Bold' : 'Regular', 10).fillColor('#171717');
			let left = this.#margin;
			for (const [index, value] of values.entries()) {
				const scope = heading ? 'Column' : index === 0 ? 'Row' : undefined;
				const options: PDFKit.Mixins.StructureElementOptions & { scope?: 'Column' | 'Row' } = { scope };
				const width = widths[index];
				row.add(
					pdf.struct(scope ? 'TH' : 'TD', options, () => {
						pdf.text(value, left + padding, top + padding, {
							width: width - 2 * padding,
							align: index ? 'right' : 'left'
						});
					})
				);
				left += width;
			}
			row.end();
			pdf.x = this.#margin;
			pdf.y = top + height;
		};
		if (pdf.y + headerHeight + (rowHeights[0] ?? 0) > pdf.page.height - pdf.page.margins.bottom) this.newPage();
		this.#structure.add(table);
		paintRow(headers, headerHeight, true);
		for (const [index, row] of rows.entries()) {
			const height = rowHeights[index];
			if (pdf.y + height > pdf.page.height - pdf.page.margins.bottom) {
				table.end();
				this.newPage();
				table = pdf.struct('Table');
				this.#structure.add(table);
				paintRow(headers, headerHeight, true);
			}
			paintRow(row, height, false);
		}
		table.end();
	}

	#artifact(text: string, x: number, y: number, attached: 'Header' | 'Footer') {
		const pdf = this.#pdf;
		pdf.markContent('Artifact', { type: 'Pagination', attached: [attached === 'Header' ? 'Top' : 'Bottom'] });
		pdf
			.font('Regular', 8)
			.fillColor('#525252')
			.text(
				text,
				x,
				y,
				attached === 'Header'
					? { width: pdf.page.width - 2 * this.#margin, height: 10, ellipsis: true }
					: { lineBreak: false }
			);
		pdf.endMarkedContent();
	}

	finish() {
		const pdf = this.#pdf;
		const { start, count } = pdf.bufferedPageRange();
		for (let index = start; index < start + count; index++) {
			pdf.switchToPage(index);
			if (this.#header) this.#artifact(this.#header, this.#margin, 16, 'Header');
			const footer = `Campus · Page ${index - start + 1} / ${count}`;
			const width = pdf.font('Regular', 8).widthOfString(footer);
			this.#artifact(footer, pdf.page.width - this.#margin - width, pdf.page.height - 28, 'Footer');
		}
		this.#structure.end();
		const bytes = new Promise<Uint8Array<ArrayBuffer>[]>((resolve, reject) => {
			const chunks: Uint8Array<ArrayBuffer>[] = [];
			pdf.on('data', (chunk: Uint8Array) => chunks.push(Uint8Array.from(chunk)));
			pdf.once('end', () => resolve(chunks));
			pdf.once('error', reject);
		});
		pdf.end();
		return bytes;
	}
}
