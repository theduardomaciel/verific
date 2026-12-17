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
});
const [name, value] = session.cookie.split("=");
await ctx.addCookies([{ name, value, domain: "localhost", path: "/" }]);
const page = await ctx.newPage();
page.on("console", (m) => {
	if (m.type() === "error")
		console.log("CONSOLE ERR:", m.text().slice(0, 300));
});
page.on("pageerror", (e) => console.log("PAGE ERR:", String(e).slice(0, 300)));
await page.goto("http://localhost:3000/certificados/" + session.slug, {
	waitUntil: "domcontentloaded",
});
await page.waitForTimeout(12000);
const text = await page.evaluate(() => document.body.innerText.slice(0, 1500));
console.log("PAGE TEXT:\n", text);
const trpc = await page
	.evaluate(async () => {
		const r = await fetch(
			"/api/trpc/getMyCertificateOffer?input=" +
				encodeURIComponent(
					JSON.stringify({
						projectId: JSON.parse(
							(document.cookie && '"{}"') || '"{}"',
						),
					}),
				),
		);
		return r.status;
	})
	.catch((e) => String(e));
console.log("trpc probe:", trpc);
await browser.close();
