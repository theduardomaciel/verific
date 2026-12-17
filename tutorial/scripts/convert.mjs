// Cuts the recorded WebM into one GIF per tutorial step.
//
// Ranges come from tutorial/raw/segments.json (timestamps logged while
// recording), padded by hand so no GIF starts mid-animation. Each step can
// override fps/width/colors: the confetti in the success dialog is expensive,
// so that step runs at a lower frame rate and palette.
//
// Usage: node convert.mjs [--only=02,03] [--fps=12] [--width=1200]
import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(here, "..", "raw", "videos");
const OUT = path.join(here, "..", "gifs");
mkdirSync(OUT, { recursive: true });

const args = process.argv.slice(2);
const arg = (name, fallback) =>
	args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const DEFAULT_FPS = Number(arg("fps", "12"));
const DEFAULT_WIDTH = Number(arg("width", "1200"));
const only = arg("only", "").split(",").filter(Boolean);

const STEPS = [
	// [saída, vídeo, início, fim, ajustes]
	["01-entrar", "01-entrar", 1.0, 6.1, {}],
	["02-abrir-certificados", "02-05-fluxo", 3.9, 7.5, {}],
	["03-escolher-o-certificado", "02-05-fluxo", 7.3, 12.0, {}],
	[
		"04-conferir-os-dados",
		"02-05-fluxo",
		12.5,
		24.9,
		{ fps: 10, colors: 160 },
	],
	[
		"05-emitir-o-certificado",
		"02-05-fluxo",
		25.2,
		32.0,
		{ fps: 8, colors: 64, dither: "none" },
	],
	[
		"06-baixar-o-pdf",
		"02-05-fluxo",
		32.2,
		34.4,
		{ fps: 9, colors: 64, dither: "none" },
	],
	["07-seus-certificados", "02-05-fluxo", 38.7, 43.9, {}],
	["08-validar", "06-validar", 0.8, 5.5, {}],
];

let total = 0;
for (const [name, video, from, to, opts] of STEPS) {
	if (only.length && !only.includes(name.slice(0, 2)) && !only.includes(name))
		continue;
	const fps = opts.fps ?? DEFAULT_FPS;
	const width = opts.width ?? DEFAULT_WIDTH;
	const colors = opts.colors ?? 192;
	const dither = opts.dither ?? "bayer:bayer_scale=5";
	const input = path.join(RAW, `${video}.webm`);
	const output = path.join(OUT, `${name}.gif`);
	const duration = to - from;
	const filter = [
		`fps=${fps}`,
		`scale=${width}:-1:flags=lanczos`,
		"split[s0][s1]",
		`[s0]palettegen=max_colors=${colors}:stats_mode=diff[p]`,
		`[s1][p]paletteuse=dither=${dither}:diff_mode=rectangle`,
	].join(",");
	execFileSync(
		"ffmpeg",
		[
			"-v",
			"error",
			"-y",
			"-ss",
			String(from),
			"-t",
			String(duration),
			"-i",
			input,
			"-vf",
			filter,
			"-loop",
			"0",
			output,
		],
		{ stdio: "inherit" },
	);
	const { size } = statSync(output);
	total += size;
	console.log(
		`${name}.gif  ${duration.toFixed(1)}s  ${fps}fps  ${(size / 1024 / 1024).toFixed(2)} MB`,
	);
}
console.log(`total: ${(total / 1024 / 1024).toFixed(2)} MB`);
