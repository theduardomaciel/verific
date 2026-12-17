// Stacks the mobile recording into the phone frame: background PNG → recorded
// screen → foreground bezel/notch, then encodes a portrait H.264 MP4
// (1080x1920). Uses the geometry written by frame.mjs.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(here, "..", "raw");
const OUT = path.join(here, "..", "video");
mkdirSync(OUT, { recursive: true });

const { screen } = JSON.parse(
	readFileSync(path.join(RAW, "frame.json"), "utf8"),
);
const input = path.join(RAW, "videos", "mobile-fluxo.webm");
const output = path.join(OUT, "tutorial-certificados-mobile.mp4");

const TRIM_START = 2.8; // skip the initial page load
const DURATION = 43.3;

const filter = [
	// cadeia da gravação: enquadra no retângulo da tela e corta o carregamento
	`[1:v]scale=${screen.w}:${screen.h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${screen.w}:${screen.h},unsharp=5:5:0.6:5:5:0.0,fps=25,trim=start=${TRIM_START}:duration=${DURATION},setpts=PTS-STARTPTS[vid]`,
	// os cantos: a gravação é retangular, a tela do aparelho não — a máscara
	// vira o alfa para nada vazar para fora da moldura
	`[3:v]format=gray,trim=duration=${DURATION},setpts=PTS-STARTPTS[mask]`,
	`[vid][mask]alphamerge[rounded]`,
	`[0:v][rounded]overlay=${screen.x}:${screen.y}:shortest=1[withscreen]`,
	`[withscreen][2:v]overlay=0:0:shortest=1,fade=t=in:st=0:d=0.6,fade=t=out:st=${DURATION - 0.8}:d=0.8,format=yuv420p[out]`,
].join(";");

execFileSync(
	"ffmpeg",
	[
		"-v",
		"error",
		"-y",
		"-loop",
		"1",
		"-i",
		path.join(RAW, "frame-bg.png"),
		"-i",
		input,
		"-loop",
		"1",
		"-i",
		path.join(RAW, "frame-fg.png"),
		"-loop",
		"1",
		"-i",
		path.join(RAW, "screen-mask.png"),
		"-filter_complex",
		filter,
		"-map",
		"[out]",
		"-t",
		String(DURATION),
		"-r",
		"25",
		"-c:v",
		"libx264",
		"-preset",
		"slow",
		"-crf",
		"23",
		"-movflags",
		"+faststart",
		output,
	],
	{ stdio: "inherit" },
);

const { size } = statSync(output);
console.log(`${output}  ${(size / 1024 / 1024).toFixed(1)} MB`);
