import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
// Records the real certificate self-issuance flow against the local dev
// server (http://localhost:3000) using Playwright, producing one WebM video
// per logical step plus a segments.json with the cut points.
//
// Visual treatment (injected via addInitScript, so it lands in the video):
//   - native cursor hidden, replaced by a smooth custom arrow cursor;
//   - every click spawns a colored ripple ring at the pointer.
//
// Usage: node record.mjs [--only=01,02] [--base=http://localhost:3000]
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

// Injected into every page: custom cursor + click ripples.
const CURSOR_INIT = `
(() => {
  const style = document.createElement('style');
  style.textContent = '*, *::before, *::after { cursor: none !important; }';
  document.head.appendChild(style);

  const cursor = document.createElement('div');
  cursor.id = 'demo-cursor';
  cursor.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;';
  cursor.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.45))"><path d="M5 3l14 7.2-6.2 1.6L9.6 18 5 3z" fill="#111827" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.documentElement.appendChild(cursor);

  let tx = innerWidth / 2, ty = innerHeight / 2, x = tx, y = ty;
  addEventListener('mousemove', (e) => { tx = e.clientX; ty = e.clientY; }, { passive: true });
  (function loop() {
    x += (tx - x) * 0.28; y += (ty - y) * 0.28;
    cursor.style.transform = 'translate(' + (x - 4) + 'px,' + (y - 2) + 'px)';
    requestAnimationFrame(loop);
  })();

  addEventListener('mousedown', (e) => {
    const ring = document.createElement('div');
    ring.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #2563eb;border-radius:9999px;width:14px;height:14px;left:' + e.clientX + 'px;top:' + e.clientY + 'px;transform:translate(-50%,-50%) scale(.4);opacity:.95;transition:transform .45s ease-out,opacity .45s ease-out;';
    document.documentElement.appendChild(ring);
    requestAnimationFrame(() => { ring.style.transform = 'translate(-50%,-50%) scale(3.2)'; ring.style.opacity = '0'; });
    setTimeout(() => ring.remove(), 500);
  }, { passive: true });
})();
`;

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
	await sleep(1400);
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

	// 05 — confirmar a emissão na revisão e baixar o PDF
	await click(
		page,
		page.locator('button:has-text("Emitir certificado")').last(),
		"confirmar emissão",
	);
	await page.waitForSelector("text=Emitido. Código:", { timeout: 30000 });
	// espera o diálogo fechar de vez (overlay não pode interceptar o clique)
	await page.waitForSelector("[role=dialog]", {
		state: "detached",
		timeout: 20000,
	});
	await sleep(1200);
	mark("05-emitido");

	const dl = page.locator('button:has-text("Baixar PDF")').first();
	await dl.scrollIntoViewIfNeeded();
	await sleep(400);
	let pdfRequested = false;
	page.on("request", (r) => {
		if (r.url().includes("/api/certificates/") && r.url().endsWith("/pdf"))
			pdfRequested = true;
	});
	const downloadPromise = page.waitForEvent("download", { timeout: 120000 });
	await click(page, dl, "Baixar PDF (banner)");
	if (!pdfRequested) {
		await sleep(3000);
		if (!pdfRequested) await click(page, dl, "Baixar PDF (tentativa 2)");
	}
	const download = await downloadPromise;
	const dlPath = path.join(RAW, "downloads", download.suggestedFilename());
	mkdirSync(path.dirname(dlPath), { recursive: true });
	await download.saveAs(dlPath);
	console.log("  download:", dlPath);
	await sleep(1200);
	mark("05-pdf-baixado");

	// aba "Seus certificados"
	await click(
		page,
		page.locator('[role=tab]:has-text("Seus certificados")'),
		"aba Seus certificados",
	);
	await page.waitForSelector('button:has-text("PDF")', { timeout: 15000 });
	await sleep(1200);
	mark("05-aba-certificados");
	await hover(
		page,
		page.locator('button:has-text("PDF")').first(),
		"botão PDF do certificado",
	);
	await sleep(1400);
	mark("end");

	await finish({ context, page, videoName: "02-05-fluxo" });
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

	if (want("01")) await step01(browser);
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
