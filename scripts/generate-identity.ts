import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const generateIdentity = async () => {
	const css = await readFile(new URL('../src/routes/layout.css', import.meta.url), 'utf8');
	const tokens = css.match(/:root\s*\{[\s\S]*?\n\}/)?.[0];
	if (!tokens) throw new Error('The Campus color tokens are missing.');
	const iconSource = new URL('../src/lib/assets/favicon.svg', import.meta.url);
	const iconColors = ['--primary', '--primary-foreground'].map((name) => {
		const value = tokens.match(new RegExp(`${name}: ([^;]+);`))?.[1];
		if (!value) throw new Error(`The ${name} identity token is missing.`);
		const color = value.replace(/var\((--[\w-]+)\)/, (_, token) => {
			const resolved = tokens.match(new RegExp(`${token}: (#[0-9a-f]+);`))?.[1];
			if (!resolved) throw new Error(`The ${token} identity color is missing.`);
			return resolved;
		});
		return `${name}: ${color};`;
	});
	const svg = (await readFile(iconSource, 'utf8')).replace(/:root\s*\{[^}]*\}/, `:root { ${iconColors.join(' ')} }`);
	await writeFile(iconSource, svg);
	const font = await readFile(new URL('../src/lib/assets/instrument-sans.woff2', import.meta.url));
	const objects = await readFile(new URL('../src/lib/assets/teaching-objects.webp', import.meta.url));
	const iconDirectory = new URL('../static/icons/', import.meta.url);
	await mkdir(iconDirectory, { recursive: true });
	const browser = await chromium.launch({ channel: 'chrome' });
	try {
		const page = await browser.newPage({ viewport: { width: 64, height: 64 }, deviceScaleFactor: 1 });
		await page.route('**/*', (route) => route.abort());
		await page.setContent(
			`<style>body { margin: 0; } svg { display: block; width: 100vw; height: 100vh; }</style>${svg}`
		);
		const smallIcons: Buffer[] = [];
		for (const size of [16, 32, 48, 180, 192, 512]) {
			await page.setViewportSize({ width: size, height: size });
			const png = await page.screenshot({
				path: new URL(`campus-${size}.png`, iconDirectory).pathname,
				omitBackground: true
			});
			if (size <= 48) smallIcons.push(png);
		}
		const header = Buffer.alloc(6 + smallIcons.length * 16);
		header.writeUInt16LE(1, 2);
		header.writeUInt16LE(smallIcons.length, 4);
		let offset = header.length;
		for (const [index, png] of smallIcons.entries()) {
			const entry = 6 + index * 16;
			header[entry] = header[entry + 1] = [16, 32, 48][index];
			header.writeUInt16LE(1, entry + 4);
			header.writeUInt16LE(32, entry + 6);
			header.writeUInt32LE(png.length, entry + 8);
			header.writeUInt32LE(offset, entry + 12);
			offset += png.length;
		}
		await writeFile(new URL('../static/favicon.ico', import.meta.url), Buffer.concat([header, ...smallIcons]));
		await page.setViewportSize({ width: 1200, height: 630 });
		await page.setContent(`<style>
			${tokens}
			@font-face { font-family: Instrument; src: url(data:font/woff2;base64,${font.toString('base64')}); font-weight: 100 900; }
			* { box-sizing: border-box; } body { margin: 0; background: var(--background); color: var(--foreground); font-family: Instrument, sans-serif; }
			main { position:relative; height: 630px; padding: 80px 96px; display: flex; flex-direction: column; justify-content: space-between; }
			header { display: flex; align-items: center; gap: 24px; color: var(--primary); font-size: 56px; font-weight: 600; letter-spacing: -0.025em; }
			svg { width: 64px; height: 64px; } .course-object{filter:hue-rotate(235deg) saturate(1.5);position:absolute;right:75px;top:125px;width:365px;height:365px;background:url(data:image/webp;base64,${objects.toString('base64')}) 0 0 / 200% 200% no-repeat} p { margin: 0; font-size: 56px; line-height: 1.25; letter-spacing: -0.025em; font-weight: 400; }
		</style><main><header>${svg}<span>Campus</span></header><p>Préparer, évaluer,<br>partager les cours.</p><span class="course-object" aria-hidden="true"></span></main>`);
		await page.evaluate(() => document.fonts.ready);
		await page.screenshot({ path: new URL('../static/campus-og.png', import.meta.url).pathname });
		const share = new URL('../static/share/', import.meta.url);
		await mkdir(share, { recursive: true });
		await page.addStyleTag({
			content: `
			main { background: var(--tint); padding: 82px 88px 106px; overflow: hidden; }
			header { color: white; font-size: 52px; }
			svg { --primary: white; --primary-foreground: var(--tint); }
			p { max-width: 615px; color: white; font-size: 80px; line-height: 1.06; font-weight: 650;
				letter-spacing: -0.035em; white-space: pre-line; }
			main::before { content: ""; position: absolute; width: 720px; height: 720px;
				left: 696px; top: -45px; border-radius: 50%; background: var(--background); }
			.course-object { width: 400px; height: 400px; right: 52px; top: 115px; }
		`
		});
		for (const [file, text, tint, position, filter] of [
			['course', 'Supports et\nconsignes\ndu cours', '#314bee', '0 0', 'hue-rotate(235deg) saturate(1.5)'],
			['directory', 'Les cours\nde la classe', '#104bb5', '0 100%', 'hue-rotate(46deg) saturate(1.35)'],
			['quiz', 'Rejoindre\nle quiz', '#6134cf', '100% 100%', 'none']
		] as const) {
			await page.evaluate(
				({ text, tint, position, filter }) => {
					document.documentElement.style.setProperty('--tint', tint);
					document.querySelector('p')!.textContent = text;
					const illustration = document.querySelector<HTMLElement>('.course-object')!;
					illustration.style.backgroundPosition = position;
					illustration.style.filter = filter;
				},
				{ text, tint, position, filter }
			);
			await page.evaluate(() => document.fonts.ready);
			await page.screenshot({ path: new URL(file + '.png', share).pathname });
		}
		console.log('Generated Campus icons and four 1200 × 630 sharing images.');
	} finally {
		await browser.close();
	}
};

await generateIdentity();
