import pdfMake from 'pdfmake/build/pdfmake.js';
import regular from 'pdfmake/fonts/Roboto/Roboto-Regular.ttf?url';
import medium from 'pdfmake/fonts/Roboto/Roboto-Medium.ttf?url';

// Both reports use only regular and bold. Resolve the local assets lazily on the first export.
pdfMake.setFonts({
	Roboto: {
		normal: new URL(regular, location.href).href,
		bold: new URL(medium, location.href).href
	}
});

export default pdfMake;
