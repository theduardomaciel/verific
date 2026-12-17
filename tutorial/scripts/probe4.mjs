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
page.on("request", (r) => {
	if (r.url().includes("/pdf")) console.log("REQ PDF");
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
await page.keyboard.type("Mariana Alves de Souza", { delay: 20 });
await page.getByLabel("CPF").first().click();
await page.keyboard.type("529.982.247-25", { delay: 20 });
await page.click('button:has-text("Continuar")');
await page.waitForSelector("text=Confirme a emissão", { timeout: 15000 });
await page.locator('button:has-text("Emitir certificado")').last().click();
await page.waitForSelector("text=Emitido. Código:", { timeout: 30000 });
await page.waitForSelector("[role=dialog]", {
	state: "detached",
	timeout: 20000,
});
await page
	.waitForSelector("[data-slot=dialog-overlay]", {
		state: "detached",
		timeout: 20000,
	})
	.catch(() => {});
await page.waitForTimeout(1500);
const dl = page.locator('button:has-text("Baixar PDF")');
console.log("count:", await dl.count());
const btn = dl.first();
await btn.scrollIntoViewIfNeeded();
const b = await btn.boundingBox();
console.log(
	"box:",
	b,
	"disabled:",
	await btn.isDisabled(),
	"visible:",
	await btn.isVisible(),
);
const at = await page.evaluate(
	({ x, y }) => {
		const el = document.elementFromPoint(x, y);
		return el ? el.outerHTML.slice(0, 200) : "null";
	},
	{ x: b.x + b.width / 2, y: b.y + b.height / 2 },
);
console.log("elementFromPoint:", at);
await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
await page.mouse.down();
await page.mouse.up();
await page.waitForTimeout(4000);
console.log(
	"after click, downloading text present:",
	await page.locator("text=Baixando").count(),
);
await page
	.waitForEvent("download", { timeout: 90000 })
	.then((d) => console.log("DOWNLOAD:", d.suggestedFilename()))
	.catch(() => console.log("no download event"));
await browser.close();
