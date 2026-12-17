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
page.on("console", (m) =>
	console.log("CONSOLE", m.type(), m.text().slice(0, 200)),
);
page.on("request", (r) => {
	if (r.url().includes("certificates"))
		console.log("REQ", r.url().slice(0, 120));
});
page.on("download", (d) =>
	console.log("DOWNLOAD EVENT:", d.suggestedFilename()),
);
await page.goto("http://localhost:3000/certificados/" + session.slug, {
	waitUntil: "domcontentloaded",
});
await page.waitForSelector('[role=tab]:has-text("Seus certificados")', {
	timeout: 60000,
});
await page.click('[role=tab]:has-text("Seus certificados")');
await page.waitForSelector('button:has-text("PDF")', { timeout: 30000 });
await page.waitForTimeout(1000);
const btn = page.locator('button:has-text("PDF")').first();
console.log("btn count:", await page.locator('button:has-text("PDF")').count());
console.log("btn disabled:", await btn.isDisabled());
const b = await btn.boundingBox();
console.log("box:", b);
await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
await page.mouse.down();
await page.mouse.up();
console.log("clicked; waiting for download…");
try {
	const dl = await page.waitForEvent("download", { timeout: 90000 });
	console.log("GOT DOWNLOAD:", dl.suggestedFilename());
	await dl.saveAs(
		path.join(here, "..", "raw", "downloads", dl.suggestedFilename()),
	);
} catch (e) {
	console.log("no download:", String(e).slice(0, 120));
	console.log(
		"body text:",
		(await page.evaluate(() => document.body.innerText)).slice(0, 600),
	);
}
await browser.close();
