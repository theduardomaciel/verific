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
	[
		"01-entrar",
		"01-entrar",
		2.4,
		5.3,
		{
			fps: 8,
			colors: 48,
			zoom: { zoom: 1.2, start: 0.4, end: 2.6, ramp: 0.5, fy: 0.55 },
		},
	],
	["02-abrir-certificados", "02-05-fluxo", 4.4, 9.1, {}],
	[
		"03-escolher-o-certificado",
		"02-05-fluxo",
		9.4,
		16.1,
		{
			fps: 8,
			colors: 48,
			zoom: {
				zoom: 1.25,
				start: 1.2,
				end: 5.9,
				ramp: 0.5,
				fx: 0.45,
				fy: 0.62,
			},
		},
	],
	[
		"04-certificados-separados",
		"03-partes",
		5.0,
		17.2,
		{ fps: 10, colors: 96, dither: "none" },
	],
	["05-escolha-sem-volta", "03-partes", 31.6, 33.8, { colors: 128 }],
	[
		"06-conferir-os-dados",
		"02-05-fluxo",
		16.2,
		28.8,
		{ fps: 10, colors: 128 },
	],
	// termina na janela de sucesso, com o código na tela: o clique em
	// "Baixar PDF" é o assunto do passo seguinte
	[
		"07-emitir-o-certificado",
		"02-05-fluxo",
		28.4,
		34.3,
		{
			fps: 8,
			colors: 24,
			dither: "none",
			zoom: { zoom: 1.15, start: 0.9, end: 5.2, ramp: 0.5, fy: 0.45 },
		},
	],
	// começa antes do clique, para o cursor chegar no botão, e termina com o
	// botão de volta ao normal — sinal de que o arquivo foi salvo
	[
		"08-baixar-o-pdf",
		"02-05-fluxo",
		34.3,
		39.9,
		{
			fps: 8,
			colors: 16,
			zoom: { zoom: 1.15, start: 0.2, end: 4.9, ramp: 0.45, fy: 0.78 },
		},
	],
	["09-seus-certificados", "02-05-fluxo", 42.0, 45.7, {}],
	["10-validar", "06-validar", 0.4, 3.7, {}],
];

// Quadro completo das gravações de desktop: o zoom recorta a partir dele.
const SOURCE = { w: 1440, h: 900 };

/**
 * Zoom suave em torno de um ponto: entra, segura e sai. `on` é o contador de
 * quadros do `zoompan` (com `d=1` e o fps já fixado antes, um por quadro), então
 * o tempo sai de `on/fps`. `fx`/`fy` são frações do quadro — 0.5, 0.5 é o
 * centro — e, no começo e no fim, a janela volta a ser o quadro inteiro, o que
 * dispensa corte seco entre o zoom e o plano aberto.
 */
function zoomFilter({ zoom, start, end, ramp = 0.8, fx = 0.5, fy = 0.5, fps }) {
	const t = `(on/${fps})`;
	const clamp = (e) => `min(max(${e},0),1)`;
	const rise = `(1-pow(1-${clamp(`(${t}-${start})/${ramp}`)},2))`;
	const fall = `(1-pow(1-${clamp(`(${end}-${t})/${ramp}`)},2))`;
	const progress = `min(${rise},${fall})`;
	const z = `(1+${(zoom - 1).toFixed(3)}*${progress})`;
	const cx = `(0.5+${(fx - 0.5).toFixed(3)}*${progress})`;
	const cy = `(0.5+${(fy - 0.5).toFixed(3)}*${progress})`;
	const x = `max(0,min(in_w-in_w/${z},${cx}*in_w-(in_w/${z})/2))`;
	const y = `max(0,min(in_h-in_h/${z},${cy}*in_h-(in_h/${z})/2))`;
	return `zoompan=z='${z}':x='${x}':y='${y}':d=1:fps=${fps}:s=${SOURCE.w}x${SOURCE.h}`;
}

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
		...(opts.zoom ? [zoomFilter({ ...opts.zoom, fps })] : []),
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
