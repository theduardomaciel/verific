import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
// Records the same issuance flow at mobile width (390x844) for the portrait
// video. One continuous video; the phone frame and the rounded corners are
// added later by frame.mjs + compose.mjs.
//
// The video passes through both paths (the separate certificates in "Partes do
// evento", then the aggregated document) so the viewer sees that the choice
// exists before the flow picks one.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resetHolder } from "./reset-demo.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const { chromium } = createRequire(
	path.join(repoRoot, "apps/web/package.json"),
)("playwright");

const RAW = path.join(here, "..", "raw");
const VIDEOS = path.join(RAW, "videos");
mkdirSync(VIDEOS, { recursive: true });

const base = "http://localhost:3000";
const session = JSON.parse(
	readFileSync(path.join(RAW, "demo-session.json"), "utf8"),
);
const [cookieName, cookieValue] = session.cookie.split("=");

const VIEW = { width: 390, height: 844 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CURSOR_INIT = readFileSync(path.join(here, "cursor-init.js"), "utf8");

let mx = VIEW.width / 2;
let my = VIEW.height / 2;
async function moveTo(page, x, y, ms = 420) {
	const sx = mx;
	const sy = my;
	const steps = Math.max(3, Math.round(ms / 16));
	for (let i = 1; i <= steps; i++) {
		const t = i / steps;
		const e = 1 - (1 - t) * (1 - t);
		mx = sx + (x - sx) * e;
		my = sy + (y - sy) * e;
		await page.mouse.move(mx, my);
		await sleep(ms / steps);
	}
}
// Rola a página em passos com easeOut, em vez do salto do scrollIntoView:
// no vídeo o movimento precisa parecer o de quem arrasta a tela.
async function scrollBy(page, delta, ms = 620) {
	if (Math.abs(delta) < 2) return;
	const start = await page.evaluate(() => window.scrollY);
	const steps = Math.max(6, Math.round(ms / 16));
	for (let i = 1; i <= steps; i++) {
		const t = i / steps;
		const eased = 1 - (1 - t) * (1 - t);
		await page.evaluate(
			(y) => window.scrollTo(0, y),
			start + delta * eased,
		);
		await sleep(ms / steps);
	}
}
/**
 * Leva o elemento para a altura `offset` da tela (0 = topo da janela, 0.5 =
 * meio) com a rolagem suave. Devolve `true` quando precisou rolar.
 */
async function scrollTo(page, locator, offset = 0.3, ms = 620) {
	const box = await locator.boundingBox();
	if (!box) return false;
	const delta = Math.round(box.y - VIEW.height * offset);
	if (Math.abs(delta) < 2) return false;
	await scrollBy(page, delta, ms);
	await sleep(180);
	return true;
}
async function click(page, locator, label) {
	await locator.scrollIntoViewIfNeeded();
	const b = await locator.boundingBox();
	if (!b) throw new Error("sem caixa para " + label);
	await moveTo(page, b.x + b.width / 2, b.y + b.height / 2, 420);
	await sleep(160);
	await page.mouse.down();
	await sleep(70);
	await page.mouse.up();
	console.log("  click:", label);
	await sleep(400);
}

async function main() {
	// começa sem documento emitido: o vídeo mostra a escolha, não o resultado
	// de uma gravação anterior
	await resetHolder(session);
	const browser = await chromium.launch({ headless: true });
	const context = await browser.newContext({
		viewport: VIEW,
		deviceScaleFactor: 1,
		isMobile: true,
		hasTouch: true,
		locale: "pt-BR",
		timezoneId: "America/Maceio",
		acceptDownloads: true,
		// a gravação do Playwright ignora o deviceScaleFactor: grava 1:1 em
		// CSS px e o vídeo é ampliado no compose (com sharpen leve)
		recordVideo: { dir: VIDEOS, size: { width: 390, height: 844 } },
	});
	await context.addInitScript(CURSOR_INIT);
	await context.addCookies([
		{
			name: cookieName,
			value: cookieValue,
			domain: "localhost",
			path: "/",
		},
	]);
	const page = await context.newPage();
	page.setDefaultTimeout(45000);
	const t0 = Date.now();
	const mark = (n) =>
		console.log(`  [t=${((Date.now() - t0) / 1000).toFixed(1)}s] ${n}`);

	await page.goto(`${base}/certificados/${session.slug}`, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector("text=Total do evento", { timeout: 90000 });
	await sleep(1200);
	mark("02-pagina");

	// passagem pelas partes: o vídeo mostra que existem os dois caminhos antes
	// de escolher o documento agregado
	const presence = page
		.locator('label:has-text("Participação no evento")')
		.first();
	await scrollTo(page, presence, 0.42, 700);
	await sleep(3000);
	mark("03-partes");
	const totalLabel = page
		.locator('label:has-text("Total do evento")')
		.first();
	await scrollTo(page, totalLabel, 0.3, 700);
	await sleep(900);
	mark("03-volta");

	await click(page, totalLabel, "Total do evento");
	await page.waitForSelector(
		"text=Entendo que, ao emitir o total do evento",
		{
			timeout: 15000,
		},
	);
	await sleep(600);
	mark("03-opcao");
	await click(
		page,
		page
			.locator(
				'label:has-text("Entendo que, ao emitir o total do evento")',
			)
			.first(),
		"ciência",
	);
	await sleep(800);
	mark("03-ack");

	await click(
		page,
		page.locator('button:has-text("Emitir certificado")').last(),
		"Emitir certificado",
	);
	await page.waitForSelector("text=Confira seus dados", { timeout: 15000 });
	await sleep(800);
	mark("04-dialogo");

	await click(page, page.locator("#confirm-holder-name"), "nome");
	await page.locator("#confirm-holder-name").fill("");
	await page.keyboard.type("Mariana Alves de Souza", { delay: 45 });
	await sleep(300);
	await click(page, page.getByLabel("CPF").first(), "CPF");
	await page.keyboard.type("529.982.247-25", { delay: 55 });
	await sleep(400);
	mark("04-dados");

	await click(
		page,
		page.locator('button:has-text("Continuar")'),
		"Continuar",
	);
	await page.waitForSelector("text=Confirme a emissão", { timeout: 15000 });
	await sleep(1200);
	mark("04-revisao");

	await click(
		page,
		page.locator('button:has-text("Emitir certificado")').last(),
		"emitir",
	);
	await page.waitForSelector("text=Certificado emitido!", { timeout: 60000 });
	await sleep(1800);
	mark("05-emitido");

	const dl = page.locator('button:has-text("Baixar PDF")').last();
	const downloadPromise = page.waitForEvent("download", { timeout: 120000 });
	await click(page, dl, "Baixar PDF");
	const download = await downloadPromise;
	const dlPath = path.join(
		RAW,
		"downloads-mobile",
		download.suggestedFilename(),
	);
	mkdirSync(path.dirname(dlPath), { recursive: true });
	await download.saveAs(dlPath);
	await sleep(800);
	mark("06-baixado");

	await click(
		page,
		page.locator('button:has-text("Ver certificados")'),
		"Ver certificados",
	);
	await page.waitForSelector('button:has-text("PDF")', { timeout: 30000 });
	await sleep(1500);
	mark("07-lista");

	const video = page.video();
	await page.close();
	await context.close();
	await browser.close();
	const p = await video.path();
	const dest = path.join(VIDEOS, "mobile-fluxo.webm");
	writeFileSync(dest, readFileSync(p));
	console.log("video:", dest);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
