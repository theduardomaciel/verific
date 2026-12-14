import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Longe de Brasília e de UTC: o código não pode depender do fuso do processo
process.env.TZ = "Asia/Tokyo";

export default defineConfig({
	plugins: [react()],
	resolve: {
		tsconfigPaths: true,
	},
	test: {
		// Node by default so pure unit tests stay out of jsdom.
		// Component tests opt into jsdom with a
		// `// @vitest-environment jsdom` pragma at the top of the file.
		environment: "node",
		setupFiles: ["./vitest.setup.ts"],
		include: ["**/*.test.{ts,tsx}"],
		// Os testes de navegador rodam noutro config (`test:browser`): aqui só
		// entram node/jsdom.
		exclude: ["node_modules", ".next", "**/*.browser.test.{ts,tsx}"],
		coverage: {
			provider: "v8",
			reporter: ["text", "lcov", "html"],
			include: [
				"lib/**/*.{ts,tsx}",
				"components/**/*.{ts,tsx}",
				"hooks/**/*.{ts,tsx}",
			],
			exclude: [
				"**/*.test.{ts,tsx}",
				"**/node_modules/**",
				"**/.next/**",
			],
		},
	},
});
