import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const { chromium } = createRequire(
	path.join(repoRoot, "apps/web/package.json"),
)("playwright");
const session = JSON.parse(
	readFileSync(path.join(here, "..", "raw", "demo-session.json"), "utf8"),
);
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
	viewport: { width: 1440, height: 900 },
	acceptDownloads: true,
});
const [name, value] = session.cookie.split("=");
await ctx.addCookies([{ name, value, domain: "localhost", path: "/" }]);
const page = await ctx.newPage();
let pdfReq = false;
page.on("request", (r) => {
	if (r.url().includes("/pdf")) {
		pdfReq = true;
		console.log("REQ PDF");
	}
});
await page.goto("http://localhost:3000/certificados/" + session.slug, {
	waitUntil: "domcontentloaded",
});
await page.waitForSelector("text=Total do evento", { timeout: 60000 });
await page.click('label:has-text("Total do evento")');
await page.waitForSelector("text=Entendo que, ao emitir o total do evento", {
	timeout: 15000,
});
await page.click('label:has-text("Entendo que, ao emitir o total do evento")');
await page.locator('button:has-text("Emitir certificado")').first().click();
await page.waitForSelector("text=Confira seus dados", { timeout: 15000 });
await page.click("#confirm-holder-name");
await page.keyboard.type("Mariana Alves de Souza", { delay: 15 });
await page.getByLabel("CPF").first().click();
await page.keyboard.type("529.982.247-25", { delay: 15 });
await page.click('button:has-text("Continuar")');
await page.waitForSelector("text=Confirme a emissão", { timeout: 15000 });
await page.locator('button:has-text("Emitir certificado")').last().click();
await page.waitForSelector("text=Emitido. Código:", { timeout: 30000 });
await page.waitForSelector("[data-slot=dialog-content]", {
	state: "detached",
	timeout: 20000,
});
await page.waitForTimeout(1500);
const dl = page.locator('button:has-text("Baixar PDF")');
console.log("count:", await dl.count());
for (let i = 0; i < (await dl.count()); i++) {
	const b = await dl.nth(i).boundingBox();
	console.log(
		i,
		"box:",
		b,
		"visible:",
		await dl.nth(i).isVisible(),
		"disabled:",
		await dl.nth(i).isDisabled(),
	);
}
const btn = dl.first();
await btn.scrollIntoViewIfNeeded();
const b = await btn.boundingBox();
const at = await page.evaluate(
	({ x, y }) => {
		const el = document.elementFromPoint(x, y);
		return el
			? el.tagName +
					" " +
					el.className.toString().slice(0, 80) +
					" | " +
					el.textContent.slice(0, 40)
			: "null";
	},
	{ x: b.x + b.width / 2, y: b.y + b.height / 2 },
);
console.log("elementFromPoint:", at);
await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
await page.mouse.down();
await page.mouse.up();
await page.waitForTimeout(5000);
console.log("pdfRequested after raw click:", pdfReq);
if (!pdfReq) {
	await btn.dispatchEvent("click");
	await page.waitForTimeout(5000);
	console.log("pdfRequested after dispatchEvent:", pdfReq);
}
try {
	const d = await page.waitForEvent("download", { timeout: 90000 });
	console.log("DOWNLOAD:", d.suggestedFilename());
} catch {
	console.log("no download event");
}
await browser.close();
