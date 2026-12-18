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
// no vídeo o movimento precisa parecer o de quem arrasta a tela. A animação
// acontece dentro da página (`requestAnimationFrame`): em passos de fora, cada
// `page.evaluate` somava um round-trip e a rolagem saía lenta.
async function scrollBy(page, delta, ms = 460) {
	if (Math.abs(delta) < 2) return;
	await page.evaluate(
		([dy, duration]) =>
			new Promise((resolve) => {
				const start = window.scrollY;
				const t0 = performance.now();
				const step = (now) => {
					const t = Math.min(1, (now - t0) / duration);
					const eased = 1 - (1 - t) * (1 - t);
					window.scrollTo(0, start + dy * eased);
					if (t < 1) requestAnimationFrame(step);
					else resolve(undefined);
				};
				requestAnimationFrame(step);
			}),
		[delta, ms],
	);
	await sleep(100);
}
/**
 * Leva o elemento para a altura `offset` da tela (0 = topo da janela, 0.5 =
 * meio) com a rolagem suave. Devolve `true` quando precisou rolar.
 */
async function scrollTo(page, locator, offset = 0.3, ms = 460) {
	const box = await locator.boundingBox();
	if (!box) return false;
	const delta = Math.round(box.y - VIEW.height * offset);
	if (Math.abs(delta) < 2) return false;
	await scrollBy(page, delta, ms);
	await sleep(140);
	return true;
}
/**
 * Só rola quando o alvo sai da faixa confortável da tela, e só o suficiente
 * para trazê-lo de volta — o clique no rodapé de um painel que acabou de
 * crescer (o aceite do total) era o que aparecia como corte seco no vídeo.
 */
async function ensureVisible(page, locator, ms = 460) {
	const box = await locator.boundingBox();
	if (!box) return;
	const safeTop = VIEW.height * 0.16;
	const safeBottom = VIEW.height * 0.78;
	if (box.y + box.height > safeBottom) {
		await scrollBy(page, Math.round(box.y + box.height - safeBottom), ms);
	} else if (box.y < safeTop) {
		await scrollBy(page, Math.round(box.y - safeTop), ms);
	}
}
async function hover(page, locator, label, ms = 340) {
	const b = await locator.boundingBox();
	if (!b) return;
	await moveTo(page, b.x + b.width / 2, b.y + b.height / 2, ms);
	await sleep(170);
	if (label) console.log("  hover:", label);
}
async function click(page, locator, label) {
	await ensureVisible(page, locator);
	const first = await locator.boundingBox();
	if (!first) throw new Error("sem caixa para " + label);
	await moveTo(
		page,
		first.x + first.width / 2,
		first.y + first.height / 2,
		420,
	);
	// A caixa pode andar entre a medida e o clique (o painel cresce, o
	// navegador ajusta a rolagem): confere de novo e corrige o ponteiro com um
	// movimento curto, em vez de clicar no vazio.
	const now = await locator.boundingBox();
	if (now) {
		const dx = now.x + now.width / 2 - (first.x + first.width / 2);
		const dy = now.y + now.height / 2 - (first.y + first.height / 2);
		if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
			await moveTo(
				page,
				now.x + now.width / 2,
				now.y + now.height / 2,
				140,
			);
		}
	}
	await sleep(120);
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

	// Dois caminhos no mesmo vídeo: a página desce até as partes do evento,
	// passa pelas opções e volta ao documento agregado. Sem paradas longas —
	// quem segura a atenção aqui é o movimento do cursor, não a espera.
	const presence = page
		.locator('label:has-text("Participação no evento")')
		.first();
	const firstActivity = page
		.locator('label:has-text("Palestra de Abertura")')
		.first();
	await scrollTo(page, presence, 0.42, 480);
	await sleep(380);
	mark("03-partes");
	await hover(page, presence, "Participação no evento");
	await hover(page, firstActivity, "atividade");
	mark("03-opcoes");
	const totalLabel = page
		.locator('label:has-text("Total do evento")')
		.first();
	await scrollTo(page, totalLabel, 0.3, 420);
	await sleep(140);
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
