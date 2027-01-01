import regular from 'pdfmake/fonts/Roboto/Roboto-Regular.ttf?url';
import medium from 'pdfmake/fonts/Roboto/Roboto-Medium.ttf?url';

const fontBytes = async (url: string) => {
	const response = await fetch(url);
	if (!response.ok) throw new Error('Unable to load the PDF font.');
	return new Uint8Array(await response.arrayBuffer());
};

export async function loadGradePdfFonts() {
	const [normal, bold] = await Promise.all([fontBytes(regular), fontBytes(medium)]);
	return { regular: normal, bold };
}

export function downloadPdf(chunks: Uint8Array<ArrayBuffer>[], filename: string) {
	const url = URL.createObjectURL(new Blob(chunks, { type: 'application/pdf' }));
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 40_000);
}
