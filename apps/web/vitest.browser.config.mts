import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// Longe de Brasília e de UTC: o código não pode depender do fuso do processo
process.env.TZ = "Asia/Tokyo";

/**
 * Testes que precisam de navegador de verdade.
 *
 * Seleção de texto, foco, `Ctrl+B` e a escolha da face pelo motor de fontes não
 * existem no jsdom — e é exatamente aí que moraram os bugs do editor de peso.
 * Rodam à parte do resto da suíte: `pnpm --filter web test:browser`.
 *
 * Chromium e Firefox porque a seleção de uma palavra difere entre os dois: o
 * Chromium leva o espaço seguinte no duplo clique, o Firefox ancora o início no
 * fim do nó anterior. O bug que o organizador via só existia no Firefox.
 */
export default defineConfig({
	plugins: [react()],
	resolve: {
		tsconfigPaths: true,
	},
	test: {
		include: ["**/*.browser.test.{ts,tsx}"],
		exclude: ["node_modules", ".next"],
		browser: {
			enabled: true,
			provider: playwright(),
			headless: true,
			instances: [{ browser: "chromium" }, { browser: "firefox" }],
		},
	},
});
