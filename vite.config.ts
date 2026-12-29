import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { quizCloudflareAdapter } from './scripts/cloudflare-adapter.js';

export default defineConfig({
	// Calendar values must share constructor identities with linked UI dependencies.
	resolve: { dedupe: ['@internationalized/date'] },
	// Prepare the PDF engine before the first export so dev does not reload mid-download.
	optimizeDeps: { include: ['pdfmake/build/pdfmake.js'] },
	build: {
		// pdfmake ships as a single browser bundle. Vite warns above 800 kB for all chunks.
		chunkSizeWarningLimit: 800
	},
	plugins: [
		{
			name: 'campus-client-budget',
			applyToEnvironment: (environment) => environment.config.consumer === 'client',
			generateBundle(_, bundle) {
				for (const chunk of Object.values(bundle)) {
					if (chunk.type !== 'chunk') continue;
					if (chunk.isDynamicEntry && chunk.facadeModuleId?.endsWith('/client/download-pdf.ts')) continue;
					const bytes = Buffer.byteLength(chunk.code);
					if (bytes > 500_000 && bytes <= 800_000)
						this.warn(`Client chunk exceeds 500 kB: ${chunk.fileName} (${bytes} bytes)`);
				}
			}
		},
		tailwindcss(),
		sveltekit({
			// The mandatory server hook preserves form CSRF checks and exempts only native
			// OAuth forms. Kit otherwise rejects them before hooks in production builds.
			csrf: { trustedOrigins: ['*'] },
			csp: {
				directives: {
					'default-src': ['self'],
					'base-uri': ['none'],
					'object-src': ['none'],
					'script-src': ['self'],
					// The UI positions overlays and applies transition styles at runtime.
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:'],
					'font-src': ['self', 'data:']
				}
			},
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
			},
			adapter: quizCloudflareAdapter()
		})
	]
});
