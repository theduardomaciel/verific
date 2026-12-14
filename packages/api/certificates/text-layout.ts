/**
 * Layout de texto rico compartilhado entre o renderer de PDF (servidor) e a
 * prévia do editor (navegador). Manter uma única implementação é o que
 * garante que a prévia e o PDF quebrem linhas e reduzam a fonte da mesma
 * forma.
 *
 * Unidades são livres: o `measure` devolve largura na mesma unidade de
 * `maxWidth` (pt no renderer, pt também na prévia) e `size` é o tamanho da
 * fonte nessa mesma unidade.
 *
 * Sintaxe suportada: `**negrito**`, `^^itálico^^`, `__sublinhado__`,
 * `~~riscado~~`, `{600}peso explícito{/}` e quebras de linha explícitas
 * (`\n`).
 *
 * Peso explícito é absoluto (o organizador escolheu o peso daquele trecho) e
 * `**` continua relativo (o degrau de ênfase acima do peso do bloco), para que
 * um modelo salvo antes desta sintaxe imprima exatamente como antes.
 */

export interface RichRun {
	text: string;
	bold: boolean;
	italic?: boolean;
	underline?: boolean;
	strike?: boolean;
	/** Peso pedido pelo token `{600}`. Ausente = o peso vem do bloco. */
	weight?: number;
}

export interface LaidOutRun extends RichRun {
	/** Peso já resolvido: é ele que escolhe a face impressa. */
	weight: number;
	width: number;
}

export interface RichLine {
	runs: LaidOutRun[];
	width: number;
}

/**
 * Mede um trecho no peso resolvido do run. O peso é numérico porque a face
 * impressa é escolhida por ele: `true/false` não distinguia 500 de 700.
 */
export type TextMeasure = (
	text: string,
	weight: number,
	size: number,
) => number;

export interface TextLayoutInput {
	text: string;
	/** Tamanho inicial da fonte. */
	size: number;
	/** Peso do bloco, base do `**` relativo. Padrão: 400. */
	weight?: number;
	/** Tamanho mínimo antes de truncar. */
	minSize: number;
	maxWidth: number;
	maxHeight: number;
	maxLines: number | null;
	/** Multiplicador de altura de linha. Padrão: 1.3 (mesmo do PDF). */
	lineHeight?: number;
	/**
	 * Métricas verticais da fonte, em múltiplos de `size` (1 = um em).
	 * Quando informadas, a altura do bloco inclui a tinta real da primeira
	 * e da última linha (`ascent + descent`) em vez de contar apenas
	 * `lineHeight`, evitando que o SVG corte acentos e descendentes.
	 */
	ascent?: number;
	descent?: number;
	/** Margem horizontal de segurança, na unidade de maxWidth. */
	widthSafety?: number;
	/** "ellipsis" para no mínimo e corta; "shrink" reduz até o piso. */
	overflow?: "ellipsis" | "shrink";
	measure: TextMeasure;
}

export interface TextLayoutResult {
	lines: RichLine[];
	/** Tamanho efetivo após o auto-shrink. */
	size: number;
	truncated: boolean;
	/** Altura de linha efetiva, na unidade de `size`. */
	lineHeight: number;
}

export const CERTIFICATE_LINE_HEIGHT = 1.3;
/** Piso absoluto do modo shrink, antes de truncar. */
export const CERTIFICATE_MIN_SHRINK_PT = 4;
/** Folga horizontal para evitar corte de antialiasing no SVG/PDF. */
export const CERTIFICATE_WIDTH_SAFETY_PT = 0.75;
/** Métricas verticais de fallback (sem acesso à fonte real). */
export const CERTIFICATE_FALLBACK_ASCENT = 1;
export const CERTIFICATE_FALLBACK_DESCENT = 0.25;

type InlineFlags = Pick<RichRun, "bold" | "italic" | "underline" | "strike"> & {
	weight?: number;
};

const INLINE_MARKERS = [
	{ token: "**", flag: "bold" },
	{ token: "^^", flag: "italic" },
	{ token: "__", flag: "underline" },
	{ token: "~~", flag: "strike" },
] as const;

/** Abertura de peso explícito: `{600}`. O fechamento é sempre `{/}`. */
const WEIGHT_TOKEN = /\{(\d{2,3})\}/;
const WEIGHT_CLOSE = "{/}";
const WEIGHT_MIN = 100;
const WEIGHT_MAX = 900;

function emptyFlags(): InlineFlags {
	return {
		bold: false,
		italic: false,
		underline: false,
		strike: false,
	};
}

/**
 * Peso com que um run é impresso. Explícito quando o texto pediu (`{600}`),
 * relativo quando só há `**`: o degrau de ênfase acima do peso do bloco, que é
 * o comportamento que os modelos salvos antes dos tokens já esperam.
 */
export function resolveRunWeight(
	run: { bold?: boolean; weight?: number },
	baseWeight: number,
): number {
	if (typeof run.weight === "number") return run.weight;
	if (run.bold) return Math.max(700, Math.min(900, baseWeight + 300));
	return baseWeight;
}

/**
 * Pesos que o texto usa de fato, já resolvidos. Serve para carregar só as
 * faces necessárias: um bloco sem token continua precisando de duas.
 */
export function collectTextWeights(text: string, baseWeight: number): number[] {
	const weights = new Set<number>([baseWeight]);
	for (const run of parseRichRuns(text)) {
		weights.add(resolveRunWeight(run, baseWeight));
	}
	return [...weights].sort((a, b) => a - b);
}

/**
 * Parser simples de marcações inline. Suporta aninhamento (`**a __b__**`),
 * marcadores sem fechamento viram texto literal e a formatação é aplicada
 * por run — mantendo o texto puro serializável no layout.
 */
function parseInline(text: string, flags: InlineFlags): RichRun[] {
	let opening: {
		token: string;
		flag: keyof InlineFlags | null;
		weight?: number;
		index: number;
	} | null = null;
	for (const marker of INLINE_MARKERS) {
		const index = text.indexOf(marker.token);
		if (index < 0) continue;
		if (!opening || index < opening.index) {
			opening = { ...marker, index };
		}
	}
	const weightMatch = WEIGHT_TOKEN.exec(text);
	if (weightMatch) {
		const value = Number(weightMatch[1]);
		if (
			value >= WEIGHT_MIN &&
			value <= WEIGHT_MAX &&
			(!opening || weightMatch.index < opening.index)
		) {
			opening = {
				token: weightMatch[0],
				flag: null,
				weight: value,
				index: weightMatch.index,
			};
		}
	}
	if (!opening) {
		return text.length > 0 ? [{ text, ...flags }] : [];
	}
	const closeToken = opening.flag === null ? WEIGHT_CLOSE : opening.token;
	const closeIndex = text.indexOf(
		closeToken,
		opening.index + opening.token.length,
	);
	if (closeIndex < 0) {
		// Marcador sem par: mantém o token como texto e segue procurando.
		const literal = text.slice(0, opening.index + opening.token.length);
		const rest = text.slice(opening.index + opening.token.length);
		return [
			...(literal ? [{ text: literal, ...flags }] : []),
			...parseInline(rest, flags),
		];
	}
	const before = text.slice(0, opening.index);
	const inner = text.slice(opening.index + opening.token.length, closeIndex);
	const after = text.slice(closeIndex + closeToken.length);
	const innerFlags: InlineFlags =
		opening.flag === null
			? { ...flags, bold: false, weight: opening.weight }
			: { ...flags, [opening.flag]: true };
	return [
		...(before ? [{ text: before, ...flags }] : []),
		...parseInline(inner, innerFlags),
		...parseInline(after, flags),
	];
}

/** Separa negrito, sublinhado e riscado em runs. */
export function parseRichRuns(text: string): RichRun[] {
	return parseInline(text, emptyFlags());
}

/** @deprecated use `parseRichRuns`. */
export const parseBoldRuns = parseRichRuns;

function sameStyle(a: RichRun, b: RichRun): boolean {
	return (
		a.bold === b.bold &&
		a.weight === b.weight &&
		Boolean(a.italic) === Boolean(b.italic) &&
		Boolean(a.underline) === Boolean(b.underline) &&
		Boolean(a.strike) === Boolean(b.strike)
	);
}

function mergeRuns(runs: LaidOutRun[]): LaidOutRun[] {
	const merged: LaidOutRun[] = [];
	for (const run of runs) {
		const last = merged[merged.length - 1];
		if (last && sameStyle(last, run)) {
			last.text += run.text;
			last.width += run.width;
		} else {
			merged.push({ ...run });
		}
	}
	return merged;
}

interface Word {
	text: string;
	bold: boolean;
	italic: boolean;
	underline: boolean;
	strike: boolean;
	/** Peso resolvido: é ele que mede e imprime. */
	weight: number;
}

interface TextToken extends Word {
	whitespace: boolean;
}

function flagsOf(run: RichRun, baseWeight: number): Omit<Word, "text"> {
	return {
		bold: run.bold,
		italic: Boolean(run.italic),
		underline: Boolean(run.underline),
		strike: Boolean(run.strike),
		weight: resolveRunWeight(run, baseWeight),
	};
}

/**
 * Tokeniza palavras e espaços preservando a ausência de espaço entre
 * runs (`foo**bar**` continua "foobar", não "foo bar"). Espaços múltiplos
 * são colapsados em um.
 */
function tokensOfParagraph(paragraph: string, baseWeight: number): TextToken[] {
	const tokens: TextToken[] = [];
	for (const run of parseRichRuns(paragraph)) {
		const pieces = run.text.split(/(\s+)/);
		for (const piece of pieces) {
			if (!piece) continue;
			if (/^\s+$/.test(piece)) {
				const last = tokens[tokens.length - 1];
				if (last && !last.whitespace) {
					tokens.push({
						text: " ",
						...flagsOf(run, baseWeight),
						whitespace: true,
					});
				}
			} else {
				tokens.push({
					text: piece,
					...flagsOf(run, baseWeight),
					whitespace: false,
				});
			}
		}
	}
	while (tokens[0]?.whitespace) tokens.shift();
	while (tokens[tokens.length - 1]?.whitespace) tokens.pop();
	return tokens;
}

/**
 * Quebra uma palavra longa demais para a largura em pedaços que cabem.
 * Sem isso, uma sequência sem espaços (ex.: "aaaa…", URL longa) encolhe a
 * fonte do bloco inteiro a cada caractere em vez de preencher as linhas.
 */
function splitWordToFit(
	word: Word,
	size: number,
	measure: TextMeasure,
	maxWidth: number,
): string[] {
	const chars = Array.from(word.text);
	if (chars.length <= 1) return [word.text];
	const parts: string[] = [];
	let current = "";
	for (const char of chars) {
		const candidate = current + char;
		const width = measure(candidate, word.weight, size);
		if (current && width > maxWidth + 1e-6) {
			parts.push(current);
			current = char;
		} else {
			current = candidate;
		}
	}
	if (current) parts.push(current);
	return parts.length > 0 ? parts : [word.text];
}

function wrapParagraph(
	tokens: TextToken[],
	input: TextLayoutInput,
	size: number,
	measure: TextMeasure,
): RichLine[] {
	if (tokens.length === 0) return [{ runs: [], width: 0 }];
	const lines: RichLine[] = [];
	let current: LaidOutRun[] = [];
	let currentWidth = 0;
	let pendingSpace: TextToken | null = null;
	const baseWeight = input.weight ?? 400;
	const spaceWidth = measure(" ", baseWeight, size);

	const pushLine = () => {
		if (current.length === 0) return;
		lines.push({ runs: mergeRuns(current), width: currentWidth });
		current = [];
		currentWidth = 0;
	};

	const styleOf = (token: Word) => ({
		bold: token.bold,
		italic: token.italic,
		underline: token.underline,
		strike: token.strike,
		weight: token.weight,
	});

	for (const token of tokens) {
		if (token.whitespace) {
			if (current.length > 0) pendingSpace = token;
			continue;
		}
		const width = measure(token.text, token.weight, size);
		// Palavra maior que a linha: quebra no meio em vez de estourar ou
		// encolher o bloco inteiro por causa de um único token.
		if (width > input.maxWidth + 1e-6) {
			pushLine();
			pendingSpace = null;
			const parts = splitWordToFit(token, size, measure, input.maxWidth);
			for (let index = 0; index < parts.length; index++) {
				const part = parts[index]!;
				const partWidth = measure(part, token.weight, size);
				if (index < parts.length - 1) {
					lines.push({
						runs: [
							{
								text: part,
								...styleOf(token),
								width: partWidth,
							},
						],
						width: partWidth,
					});
				} else {
					current.push({
						text: part,
						...styleOf(token),
						width: partWidth,
					});
					currentWidth = partWidth;
				}
			}
			continue;
		}
		// Só materializa o espaço se a próxima palavra couber na mesma
		// linha; assim não sobra espaço no fim nem entre runs sem espaço.
		const extraSpace = pendingSpace ? spaceWidth : 0;
		const nextWidth =
			current.length === 0 ? width : currentWidth + extraSpace + width;
		if (current.length > 0 && nextWidth > input.maxWidth) {
			pushLine();
			pendingSpace = null;
		}
		if (current.length > 0 && pendingSpace) {
			current.push({
				text: " ",
				...styleOf(pendingSpace),
				width: spaceWidth,
			});
			currentWidth += spaceWidth;
		}
		pendingSpace = null;
		current.push({
			text: token.text,
			...styleOf(token),
			width,
		});
		currentWidth += width;
	}
	pushLine();
	return lines;
}

function buildLines(
	input: TextLayoutInput,
	size: number,
	measure: TextMeasure,
): RichLine[] {
	const paragraphs = input.text.split("\n");
	if (paragraphs.length === 0) return [];
	const lines: RichLine[] = [];
	for (const paragraph of paragraphs) {
		lines.push(
			...wrapParagraph(
				tokensOfParagraph(paragraph, input.weight ?? 400),
				input,
				size,
				measure,
			),
		);
	}
	return lines;
}

function lineFitsWidth(line: RichLine, maxWidth: number): boolean {
	return line.width <= maxWidth + 1e-6;
}

/** Corta a linha até caber com reticências, preservando os runs. */
function ellipsizeLine(line: RichLine, input: TextLayoutInput): RichLine {
	const ellipsisWidth = input.measure("…", input.weight ?? 400, input.size);
	const runs = line.runs.map((run) => ({ ...run }));
	while (runs.length > 0) {
		const last = runs[runs.length - 1]!;
		const chars = Array.from(last.text);
		if (chars.length === 0) {
			runs.pop();
			continue;
		}
		chars.pop();
		last.text = chars.join("");
		last.width = input.measure(last.text, last.weight, input.size);
		const width =
			runs.reduce((total, run) => total + run.width, 0) + ellipsisWidth;
		if (width <= input.maxWidth + 1e-6) break;
	}
	const trimmed = runs.filter((run) => run.text.length > 0);
	const width =
		trimmed.reduce((total, run) => total + run.width, 0) + ellipsisWidth;
	return {
		runs: [
			...trimmed,
			{
				text: "…",
				bold: false,
				italic: false,
				underline: false,
				strike: false,
				weight: input.weight ?? 400,
				width: ellipsisWidth,
			},
		],
		width,
	};
}

/**
 * Faz wrap, reduz a fonte até `minSize` e, se ainda não couber, trunca com
 * reticências. Nunca devolve uma linha mais larga que `maxWidth` (exceto um
 * único caractere/word indivisível, que também é cortado).
 */
export function layoutCertificateText(
	input: TextLayoutInput,
): TextLayoutResult {
	const lineHeight = input.lineHeight ?? CERTIFICATE_LINE_HEIGHT;
	const maxLines = input.maxLines ?? Number.POSITIVE_INFINITY;
	const measure = input.measure;
	const maxWidth = Math.max(
		0,
		input.maxWidth - (input.widthSafety ?? CERTIFICATE_WIDTH_SAFETY_PT),
	);
	const effective: TextLayoutInput = { ...input, maxWidth };
	const hasMetrics =
		Number.isFinite(input.ascent) &&
		Number.isFinite(input.descent) &&
		(input.ascent ?? 0) + (input.descent ?? 0) > 0;
	const ascent = hasMetrics ? Math.max(0, input.ascent!) : 0;
	const descent = hasMetrics ? Math.max(0, input.descent!) : 0;
	/**
	 * Altura ocupada por `lineCount` linhas. Sem métricas, mantém o
	 * comportamento histórico (`lineCount * lineHeight`). Com métricas, a
	 * primeira linha contribui com `ascent` e a última com `descent`, e as
	 * demais apenas com o espaçamento `lineHeight`.
	 */
	const heightFor = (lineCount: number, size: number) =>
		hasMetrics
			? (Math.max(0, lineCount - 1) * lineHeight + ascent + descent) *
				size
			: lineCount * size * lineHeight;
	const shrinkFloor =
		input.overflow === "shrink"
			? Math.min(input.minSize, CERTIFICATE_MIN_SHRINK_PT)
			: input.minSize;

	let size = Math.max(shrinkFloor, input.size);
	let lines = buildLines(effective, size, measure);

	const overflows = () =>
		lines.length > maxLines ||
		heightFor(lines.length, size) > input.maxHeight + 1e-6 ||
		lines.some((line) => !lineFitsWidth(line, maxWidth));

	while (size > shrinkFloor && overflows()) {
		size = Math.max(shrinkFloor, Math.round((size - 0.5) * 10) / 10);
		lines = buildLines(effective, size, measure);
	}

	let truncated = false;
	if (lines.length > maxLines) {
		lines = lines.slice(0, maxLines);
		truncated = true;
	}
	while (
		lines.length > 1 &&
		heightFor(lines.length, size) > input.maxHeight + 1e-6
	) {
		lines = lines.slice(0, -1);
		truncated = true;
	}

	lines = lines.map((line) => {
		if (lineFitsWidth(line, maxWidth)) return line;
		truncated = true;
		return ellipsizeLine(line, { ...effective, size });
	});

	if (truncated && lines.length > 0) {
		const index = lines.length - 1;
		const last = lines[index]!;
		if (!last.runs.some((run) => run.text.endsWith("…"))) {
			const ellipsisWidth = input.measure("…", input.weight ?? 400, size);
			if (last.width + ellipsisWidth <= maxWidth + 1e-6) {
				last.runs = [
					...last.runs,
					{
						text: "…",
						bold: false,
						italic: false,
						underline: false,
						strike: false,
						weight: input.weight ?? 400,
						width: ellipsisWidth,
					},
				];
				last.width += ellipsisWidth;
			} else {
				lines[index] = ellipsizeLine(last, { ...effective, size });
			}
		}
	}

	return { lines, size, truncated, lineHeight };
}

/**
 * Estima o maior tamanho de fonte em que TODO o texto cabe na caixa, sem
 * reduzir de novo nem aplicar reticências. É uma busca binária porque a
 * contagem de linhas muda com o tamanho: uma estimativa linear escolhia
 * 128pt e o texto quebrava em poucas linhas visíveis.
 */
export function estimateFontSizeForBox(input: {
	text: string;
	maxWidth: number;
	maxHeight: number;
	lineHeight?: number;
	ascent?: number;
	descent?: number;
	minSize: number;
	maxSize: number;
	widthSafety?: number;
	measure: TextMeasure;
}): number {
	const lineHeight = input.lineHeight ?? CERTIFICATE_LINE_HEIGHT;
	const ascent = input.ascent ?? CERTIFICATE_FALLBACK_ASCENT;
	const descent = input.descent ?? CERTIFICATE_FALLBACK_DESCENT;
	const min = Math.max(1, input.minSize);
	const max = Math.max(min, input.maxSize);
	if (!(input.maxHeight > 0) || !(input.maxWidth > 0)) return min;

	const fits = (size: number): boolean => {
		const fitted = layoutCertificateText({
			text: input.text,
			size,
			minSize: size,
			maxWidth: input.maxWidth,
			maxHeight: input.maxHeight,
			maxLines: null,
			lineHeight,
			ascent,
			descent,
			widthSafety: input.widthSafety,
			overflow: "ellipsis",
			measure: input.measure,
		});
		if (fitted.truncated || fitted.lines.length === 0) return false;
		const lines = fitted.lines.length;
		const height = ((lines - 1) * lineHeight + ascent + descent) * size;
		return height <= input.maxHeight + 1e-6;
	};

	if (!fits(min)) return min;
	if (fits(max)) return max;

	let low = min;
	let high = max;
	for (let pass = 0; pass < 14; pass++) {
		const middle = (low + high) / 2;
		if (fits(middle)) low = middle;
		else high = middle;
	}
	return Math.floor(low * 10) / 10;
}
