import { writeFileSync } from "node:fs";
// Renders the portrait video chrome: a 1080x1920 background (gradient, titles,
// phone body) and a foreground layer with the bezel ring, notch and a
// transparent screen area. Both are PNGs; compose.mjs stacks them around the
// recorded screen. Geometry is written to raw/frame.json so the compose step
// places the video exactly.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const { chromium } = createRequire(
	path.join(repoRoot, "apps/web/package.json"),
)("playwright");

const W = 1080;
const H = 1920;
const BEZEL = 18;
const SCREEN = { w: 704, h: 1514, radius: 52 };
const BODY = {
	w: SCREEN.w + BEZEL * 2,
	h: SCREEN.h + BEZEL * 2,
	radius: SCREEN.radius + BEZEL,
};
const BODY_X = Math.round((W - BODY.w) / 2);
const BODY_Y = 250;
const SCREEN_X = BODY_X + BEZEL;
const SCREEN_Y = BODY_Y + BEZEL;

const common = `
	html, body { margin: 0; padding: 0; width: ${W}px; height: ${H}px; }
	body {
		font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
		-webkit-font-smoothing: antialiased;
	}
`;

const background = `<!doctype html><html><head><meta charset="utf-8"><style>
	${common}
	body {
		background:
			radial-gradient(1200px 700px at 15% -10%, #1e40af 0%, rgba(30,64,175,0) 60%),
			radial-gradient(900px 600px at 110% 10%, #0ea5e9 0%, rgba(14,165,233,0) 55%),
			linear-gradient(160deg, #0b1220 0%, #111c33 55%, #0a1020 100%);
		color: #fff;
		position: relative;
	}
	.title { position: absolute; top: 104px; width: 100%; text-align: center; }
	.title h1 { margin: 0; font-size: 54px; font-weight: 700; letter-spacing: -0.8px; }
	.title p { margin: 16px 0 0; font-size: 27px; color: rgba(255,255,255,.66); font-weight: 400; }
	.body {
		position: absolute; left: ${BODY_X}px; top: ${BODY_Y}px;
		width: ${BODY.w}px; height: ${BODY.h}px; border-radius: ${BODY.radius}px;
		background: #0b0f19;
		box-shadow:
			0 0 0 2px rgba(255,255,255,.08),
			0 40px 120px rgba(0,0,0,.55),
			0 0 160px rgba(37,99,235,.35);
	}
	.screen { position: absolute; left: ${SCREEN_X}px; top: ${SCREEN_Y}px;
		width: ${SCREEN.w}px; height: ${SCREEN.h}px; border-radius: ${SCREEN.radius}px;
		background: #fff; }
	.caption { position: absolute; bottom: 42px; width: 100%; text-align: center;
		font-size: 26px; color: rgba(255,255,255,.42); letter-spacing: .5px; }
</style></head><body>
	<div class="title">
		<h1>Como emitir seu certificado</h1>
		<p>Jornada Universitária de Exemplo &middot; passo a passo</p>
	</div>
	<div class="body"></div>
	<div class="screen"></div>
	<div class="caption">verifIC</div>
</body></html>`;

const foreground = `<!doctype html><html><head><meta charset="utf-8"><style>
	${common}
	body { background: transparent; position: relative; }
	.bezel {
		position: absolute; left: ${SCREEN_X}px; top: ${SCREEN_Y}px;
		width: ${SCREEN.w}px; height: ${SCREEN.h}px;
		border-radius: ${SCREEN.radius}px;
		border: ${BEZEL}px solid #0b0f19;
		box-sizing: border-box;
	}
	.inner { position: absolute; left: ${SCREEN_X}px; top: ${SCREEN_Y}px;
		width: ${SCREEN.w}px; height: ${SCREEN.h}px; border-radius: ${SCREEN.radius}px;
		box-shadow: inset 0 0 0 2px rgba(255,255,255,.10), inset 0 0 24px rgba(0,0,0,.25);
		box-sizing: border-box; }
	.notch { position: absolute; left: ${SCREEN_X + SCREEN.w / 2 - 78}px; top: ${SCREEN_Y + 14}px;
		width: 156px; height: 30px; border-radius: 999px; background: #05070c; }
	.btn { position: absolute; width: 6px; border-radius: 3px; background: #1f2937; }
	.btn.power { left: ${BODY_X + BODY.w - 2}px; top: ${BODY_Y + 420}px; height: 110px; }
	.btn.vol1 { left: ${BODY_X - 4}px; top: ${BODY_Y + 330}px; height: 74px; }
	.btn.vol2 { left: ${BODY_X - 4}px; top: ${BODY_Y + 424}px; height: 74px; }
</style></head><body>
	<div class="bezel"></div>
	<div class="inner"></div>
	<div class="notch"></div>
	<div class="btn vol1"></div>
	<div class="btn vol2"></div>
	<div class="btn power"></div>
</body></html>`;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
	viewport: { width: W, height: H },
	deviceScaleFactor: 1,
});
const page = await context.newPage();

async function shot(html, out, transparent) {
	await page.setContent(html, { waitUntil: "load" });
	await page.waitForTimeout(120);
	await page.screenshot({ path: out, omitBackground: transparent });
	console.log("written:", out);
}

const bg = path.join(here, "..", "raw", "frame-bg.png");
const fg = path.join(here, "..", "raw", "frame-fg.png");
await shot(background, bg, false);
await shot(foreground, fg, true);
await browser.close();

writeFileSync(
	path.join(here, "..", "raw", "frame.json"),
	JSON.stringify(
		{ canvas: { W, H }, screen: { ...SCREEN, x: SCREEN_X, y: SCREEN_Y } },
		null,
		2,
	),
);
console.log("geometry:", { SCREEN_X, SCREEN_Y, SCREEN });
