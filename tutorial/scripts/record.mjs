import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
// Records the real certificate self-issuance flow against the local dev
// server (http://localhost:3000) using Playwright, producing one WebM video
// per logical step plus a segments.json with the cut points.
//
// Two paths are recorded with the same holder: the aggregated document
// (02-05-fluxo) and the separate certificates — presence + per activity
// (03-partes). Between them the issued documents are deleted, because each
// path needs a clean state (emitting one closes the other).
//
// Visual treatment (injected via addInitScript, so it lands in the video):
//   - native cursor hidden, replaced by a smooth custom arrow cursor;
//   - every click spawns a colored ripple ring at the pointer.
//
// Usage: node record.mjs [--only=01,02,03,06] [--base=http://localhost:3000]
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resetHolder } from "./reset-demo.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const webRequire = createRequire(path.join(repoRoot, "apps/web/package.json"));
const { chromium } = webRequire("playwright");

const RAW = path.join(here, "..", "raw");
const VIDEOS = path.join(RAW, "videos");
mkdirSync(VIDEOS, { recursive: true });

const args = process.argv.slice(2);
const base =
	args.find((a) => a.startsWith("--base="))?.split("=")[1] ??
	"http://localhost:3000";
const only = args
	.find((a) => a.startsWith("--only="))
	?.split("=")[1]
	?.split(",");

const session = JSON.parse(
	readFileSync(path.join(RAW, "demo-session.json"), "utf8"),
);
const COOKIE = session.cookie;
const SLUG = session.slug;

const VIEW = { width: 1440, height: 900 };

// cursor + ripples + dev indicator hidden, shared with the mobile recorder
const CURSOR_INIT = readFileSync(path.join(here, "cursor-init.js"), "utf8");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- mouse helpers (deliberate, eased movement) ----------------------------
let mx = VIEW.width / 2;
let my = VIEW.height / 2;
async function moveTo(page, x, y, ms = 550) {
	const sx = mx;
	const sy = my;
	const steps = Math.max(3, Math.round(ms / 16));
	for (let i = 1; i <= steps; i++) {
		const t = i / steps;
		const e = 1 - (1 - t) * (1 - t); // easeOut
		mx = sx + (x - sx) * e;
		my = sy + (y - sy) * e;
		await page.mouse.move(mx, my);
		await sleep(ms / steps);
	}
}
async function center(locator) {
	const b = await locator.boundingBox();
	if (!b) throw new Error("no bounding box for " + locator);
	return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function click(page, locator, label) {
	const { x, y } = await center(locator);
	await moveTo(page, x, y, 500);
	await sleep(180);
	await page.mouse.down();
	await sleep(70);
	await page.mouse.up();
	if (label) console.log("  click:", label);
	await sleep(350);
}
async function hover(page, locator, label) {
	const { x, y } = await center(locator);
	await moveTo(page, x, y, 600);
	if (label) console.log("  hover:", label);
}

// --- recording session ------------------------------------------------------
const segments = {};
let t0 = 0;
let currentVideo = "";
const mark = (name) => {
	(segments[currentVideo] ??= []).push({ name, t: Date.now() - t0 });
	console.log(`  [t=${((Date.now() - t0) / 1000).toFixed(1)}s] ${name}`);
};

async function newPage(browser, { videoName, withCookie }) {
	const context = await browser.newContext({
		viewport: VIEW,
		deviceScaleFactor: 1,
		locale: "pt-BR",
		timezoneId: "America/Maceio",
		acceptDownloads: true,
		recordVideo: { dir: VIDEOS, size: VIEW },
	});
	await context.addInitScript(CURSOR_INIT);
	if (withCookie) {
		const [name, value] = COOKIE.split("=");
		await context.addCookies([
			{ name, value, domain: "localhost", path: "/", httpOnly: true },
		]);
	}
	const page = await context.newPage();
	page.setDefaultTimeout(30000);
	return { context, page, videoName };
}
async function finish({ context, page, videoName }) {
	const video = page.video();
	await page.close();
	await context.close();
	if (video) {
		const p = await video.path();
		const dest = path.join(VIDEOS, videoName + ".webm");
		writeFileSync(dest, readFileSync(p));
		console.log("  video:", dest);
	}
}

// --- steps -------------------------------------------------------------------
async function step01(browser) {
	console.log("step 01-entrar (login)");
	currentVideo = "01-entrar";
	t0 = Date.now();
	const { context, page } = await newPage(browser, {
		videoName: "01-entrar",
		withCookie: false,
	});
	await page.goto(`${base}/certificados/${SLUG}`, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForURL(/\/auth/, { timeout: 30000 });
	await page.waitForSelector('button:has-text("Continuar com Google")', {
		timeout: 30000,
	});
	await sleep(900);
	mark("login-page");
	await hover(
		page,
		page.locator('button:has-text("Continuar com Google")'),
		"Continuar com Google",
	);
	await sleep(1600);
	mark("end");
	await finish({ context, page, videoName: "01-entrar" });
}

async function step02to05(browser) {
	console.log("steps 02-05 (fluxo de emissão, um vídeo contínuo)");
	currentVideo = "02-05-fluxo";
	t0 = Date.now();
	const { context, page } = await newPage(browser, {
		videoName: "02-05-fluxo",
		withCookie: true,
	});

	// 02 — abrir o link do e-mail (página de certificados do evento)
	await page.goto(`${base}/certificados/${SLUG}`, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector("text=Emitir", { timeout: 60000 });
	await page.waitForSelector("text=Total do evento", { timeout: 60000 });
	await sleep(1200);
	// as duas abas: o cursor passa por elas antes de ficar na aba Emitir
	await hover(
		page,
		page.getByRole("tab", { name: "Seus certificados" }),
		"aba Seus certificados",
	);
	await sleep(800);
	await hover(page, page.getByRole("tab", { name: "Emitir" }), "aba Emitir");
	await sleep(800);
	mark("02-pagina-aberta");

	// 03 — escolher "Total do evento" e confirmar o fechamento das partes
	const option = page.locator('label:has-text("Total do evento")').first();
	await click(page, option, "opção Total do evento");
	await page.waitForSelector(
		"text=Entendo que, ao emitir o total do evento",
		{ timeout: 15000 },
	);
	await sleep(700);
	mark("03-opcao-selecionada");
	const ack = page
		.locator('label:has-text("Entendo que, ao emitir o total do evento")')
		.first();
	await click(page, ack, "checkbox de ciência");
	await sleep(900);
	mark("03-ack-marcado");

	// 04 — clicar em Emitir certificado e preencher a conferência de dados
	const emitBtn = page
		.locator('button:has-text("Emitir certificado")')
		.last();
	await click(page, emitBtn, "botão Emitir certificado");
	await page.waitForSelector("text=Confira seus dados", { timeout: 15000 });
	await sleep(900);
	mark("04-dialogo-aberto");

	// corrige o nome no certificado
	const nameInput = page.locator("#confirm-holder-name");
	await click(page, nameInput, "campo Nome no certificado");
	await nameInput.fill("");
	await page.keyboard.type("Mariana Alves de Souza", { delay: 45 });
	await sleep(400);
	// preenche o CPF que faltou na inscrição
	const cpf = page.getByLabel("CPF").first();
	await click(page, cpf, "campo CPF");
	await page.keyboard.type("529.982.247-25", { delay: 55 });
	await sleep(500);
	mark("04-dados-preenchidos");

	await click(
		page,
		page.locator('button:has-text("Continuar")'),
		"Continuar",
	);
	await page.waitForSelector("text=Confirme a emissão", { timeout: 15000 });
	await sleep(1200);
	mark("04-revisao");

	// 05 — confirmar a emissão na revisão, baixar o PDF e ver o documento
	// na lista (o diálogo de sucesso tem prévia, código e confete)
	await click(
		page,
		page.locator('button:has-text("Emitir certificado")').last(),
		"confirmar emissão",
	);
	await page.waitForSelector("text=Certificado emitido!", { timeout: 60000 });
	await sleep(1800); // confete + leitura do código
	mark("05-emitido");

	// botão do rodapé do diálogo de sucesso (sem toast por cima)
	const dl = page.locator('button:has-text("Baixar PDF")').last();
	const downloadPromise = page.waitForEvent("download", { timeout: 120000 });
	await click(page, dl, "Baixar PDF");
	const download = await downloadPromise;
	const dlPath = path.join(RAW, "downloads", download.suggestedFilename());
	mkdirSync(path.dirname(dlPath), { recursive: true });
	await download.saveAs(dlPath);
	console.log("  download:", dlPath);
	await sleep(900);
	mark("05-pdf-baixado");

	// "Ver certificados" fecha o diálogo e destaca o documento na lista
	await click(
		page,
		page.locator('button:has-text("Ver certificados")'),
		"Ver certificados",
	);
	await page.waitForSelector('button:has-text("PDF")', { timeout: 30000 });
	await sleep(700);
	mark("05-ver-certificados");
	await hover(
		page,
		page.locator('button:has-text("PDF")').first(),
		"botão PDF do certificado",
	);
	await sleep(1400);
	mark("end");

	await finish({ context, page, videoName: "02-05-fluxo" });
}

async function step03partes(browser) {
	console.log("step 03-partes (certificados separados)");
	currentVideo = "03-partes";
	t0 = Date.now();
	const { context, page } = await newPage(browser, {
		videoName: "03-partes",
		withCookie: true,
	});

	await page.goto(`${base}/certificados/${SLUG}`, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector("text=Partes do evento", { timeout: 60000 });
	await sleep(1200);
	mark("03-pagina");

	// 03a — as partes: a presença e os documentos por atividade
	const presence = page
		.locator('label:has-text("Participação no evento")')
		.first();
	await presence.scrollIntoViewIfNeeded();
	await sleep(700);
	mark("03-partes-na-tela");
	await hover(page, presence, "Participação no evento");
	await sleep(1000);
	const activity = page
		.locator('label:has-text("Oficina de Emissão de Certificados")')
		.first();
	await hover(page, activity, "atividade");
	await sleep(1000);
	mark("03-opcoes");

	// 03b — escolher um dos documentos separados
	await click(page, presence, "opção Participação no evento");
	await sleep(900);
	mark("03-selecionada");

	await click(
		page,
		page.locator('button:has-text("Emitir certificado")').last(),
		"botão Emitir certificado",
	);
	await page.waitForSelector("text=Confira seus dados", { timeout: 15000 });
	await sleep(1000);
	mark("03-dialogo");

	// o CPF ficou em branco na inscrição — a conferência pede o mesmo dado
	// antes de emitir qualquer documento
	const cpf = page.getByLabel("CPF").first();
	await click(page, cpf, "campo CPF");
	await page.keyboard.type("529.982.247-25", { delay: 55 });
	await sleep(500);
	mark("03-dados");

	// daqui para frente é a mesma conferência da outra etapa, resumida
	await click(
		page,
		page.locator('button:has-text("Continuar")'),
		"Continuar",
	);
	await page.waitForSelector("text=Confirme a emissão", { timeout: 15000 });
	await sleep(1500);
	mark("03-revisao");

	await click(
		page,
		page.locator('button:has-text("Emitir certificado")').last(),
		"confirmar emissão",
	);
	await page.waitForSelector("text=Certificado emitido!", { timeout: 60000 });
	await sleep(1600);
	mark("03-emitido");

	// 03c — fechado o diálogo, o total do evento já não pode ser emitido
	await page.keyboard.press("Escape");
	await sleep(800);
	const total = page.locator('label:has-text("Total do evento")').first();
	await total.scrollIntoViewIfNeeded();
	await hover(page, total, "Total do evento bloqueado");
	await sleep(2400);
	mark("03-bloqueado");
	await sleep(700);
	mark("end");

	await finish({ context, page, videoName: "03-partes" });
}

async function step06(browser, code) {
	console.log("step 06-validar");
	const { context, page } = await newPage(browser, {
		videoName: "06-validar",
		withCookie: false,
	});
	await page.goto(`${base}/validar/${code}`, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector("text=/certificado/i", { timeout: 60000 });
	await sleep(1500);
	await finish({ context, page, videoName: "06-validar" });
}

// Os dois caminhos precisam de estado limpo — emitir o total fecha as partes e
// emitir uma parte fecha o total (ver reset-demo.mjs).

async function main() {
	// warm up dev-server routes so recordings don't show compilation spinners
	console.log("warming routes…");
	for (const p of [
		"/auth",
		`/certificados/${SLUG}`,
		`/${SLUG}`,
		"/validar",
		// compiles the PDF route without touching data (404 on unknown id)
		"/api/certificates/00000000-0000-0000-0000-000000000000/pdf",
	]) {
		await fetch(base + p, {
			headers: { cookie: COOKIE },
			redirect: "manual",
		}).catch(() => {});
	}

	const browser = await chromium.launch({ headless: true });
	const want = (n) => !only || only.includes(n);

	// a gravação anterior pode ter deixado documento emitido; o 01 não depende
	// disso, mas os dois caminhos sim
	await resetHolder(session);

	if (want("01")) await step01(browser);
	// os separados primeiro: gravados no estado limpo do setup
	if (want("03")) {
		await step03partes(browser);
		await resetHolder(session);
	}
	if (want("02")) await step02to05(browser);

	// código do certificado emitido (para a página de validação)
	if (want("06")) {
		const { devPool, q } = await import("./db.mjs");
		const pool = devPool();
		const rows = await q(
			pool,
			`select code from event_certificates ec join projects p on p.id = ec.project_id
			 where p.url = $1 and ec.revoked_at is null order by ec.issued_at desc limit 1`,
			[SLUG],
		);
		await pool.end();
		if (rows[0]) await step06(browser, rows[0].code);
		else console.log("nenhum certificado emitido; pulando 06");
	}

	await browser.close();
	writeFileSync(
		path.join(RAW, "segments.json"),
		JSON.stringify({ base, videos: segments }, null, 2),
	);
	console.log("done. segments:", JSON.stringify(segments));
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
