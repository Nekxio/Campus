import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: './tests/browser',
	tsconfig: './tests/browser/tsconfig.json',
	workers: 1,
	fullyParallel: false,
	retries: 0,
	// Each scenario includes an isolated cold Vite/Workers startup, then real WebAuthn and UI work.
	timeout: 240000,
	expect: { timeout: 15000 },
	outputDir: '.playwright-mcp/browser-tests/results',
	reporter: [['list'], ['html', { outputFolder: '.playwright-mcp/browser-tests/report', open: 'never' }]],
	use: {
		browserName: 'chromium',
		channel: process.env.PLAYWRIGHT_BROWSERS_PATH === '0' ? 'chromium' : 'chrome',
		trace: 'off',
		video: 'off',
		screenshot: 'off',
		serviceWorkers: 'block',
		acceptDownloads: true
	},
	projects: [
		{ name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
		{
			name: 'mobile',
			testMatch: [
				'**/correction-responsive.spec.ts',
				'**/home-responsive.spec.ts',
				'**/mobile-integration.spec.ts',
				'**/module-short-creation.spec.ts',
				'**/navigation-coherence.spec.ts',
				'**/pdf.spec.ts',
				'**/precision-module.spec.ts',
				'**/public-course-presentation.spec.ts',
				'**/publication.spec.ts',
				'**/quiz-student.spec.ts',
				'**/quiz-teacher.spec.ts',
				'**/studio-reading.spec.ts',
				'**/visual-harmonization.spec.ts'
			],
			use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
		}
	]
});
