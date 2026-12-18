import sharp from "sharp";

/**
 * Tira o fundo chapado (branco ou preto) da arte de uma assinatura.
 *
 * A assinatura ideal é traço sobre PNG transparente, mas o que chega do painel
 * muitas vezes é o recorte de um papel — fundo branco opaco — ou uma rubrica
 * clara sobre fundo preto. Sobre a chapa do card da biblioteca isso passa;
 * sobre a arte do certificado vira uma caixa atrás do nome, no editor e no PDF.
 *
 * A decisão olha só a moldura da imagem: se ela é opaca e de cor uniforme,
 * perto do branco ou do preto, aquilo é fundo. O traço é o pixel mais distante
 * do fundo — é ele que define o intervalo da mistura —, e cada pixel vira
 * cobertura (alfa) pela sua posição nesse intervalo. A cor é desmultiplicada
 * para a borda não sair mais clara que o traço, que é o halo visível sobre arte
 * escura.
 *
 * Quem já tem alfa na moldura, ou fundo de outra cor (papel amarelado, foto),
 * volta como veio: `null` significa "nada a fazer". O arquivo guardado não
 * muda — quem chama decide o que fazer com o resultado, e é o mesmo desenho no
 * editor e no PDF.
 */

/** Moldura acima disto é fundo branco. */
const WHITE_FLOOR = 240;

/** Moldura abaixo disto é fundo preto. */
const BLACK_CEIL = 15;

/** Quanto a cor da moldura pode variar, por canal, e continuar "chapada". */
const UNIFORM_SPREAD = 16;

function clampChannel(value: number): number {
	if (value < 0) return 0;
	if (value > 255) return 255;
	return Math.round(value);
}

function luminance(r: number, g: number, b: number): number {
	return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Cor média da moldura de 1 px, ou `null` quando ela não serve para decidir
 * (pixel transparente, ou cor espalhada demais para ser fundo chapado).
 */
function flatBorder(data: Buffer, width: number, height: number) {
	let count = 0;
	let sumR = 0;
	let sumG = 0;
	let sumB = 0;
	let minAlpha = 255;
	let lowR = 255;
	let lowG = 255;
	let lowB = 255;
	let highR = 0;
	let highG = 0;
	let highB = 0;

	for (let y = 0; y < height; y++) {
		const edgeRow = y === 0 || y === height - 1;
		// Nas linhas do meio só as duas pontas: a moldura é o contorno.
		const step = edgeRow ? 1 : Math.max(1, width - 1);
		for (let x = 0; x < width; x += step) {
			const i = (y * width + x) * 4;
			const r = data[i] ?? 0;
			const g = data[i + 1] ?? 0;
			const b = data[i + 2] ?? 0;
			const alpha = data[i + 3] ?? 0;
			if (alpha < minAlpha) minAlpha = alpha;
			sumR += r;
			sumG += g;
			sumB += b;
			count += 1;
			if (r < lowR) lowR = r;
			if (r > highR) highR = r;
			if (g < lowG) lowG = g;
			if (g > highG) highG = g;
			if (b < lowB) lowB = b;
			if (b > highB) highB = b;
		}
	}

	if (count === 0 || minAlpha < 250) return null;
	const spread = Math.max(highR - lowR, highG - lowG, highB - lowB);
	if (spread > UNIFORM_SPREAD) return null;

	return { r: sumR / count, g: sumG / count, b: sumB / count };
}

/**
 * Cor do traço num pixel que é mistura de fundo e tinta, com a cobertura
 * `coverage`: desfaz a mistura para a borda não ficar mais clara que o traço.
 */
function unpremultiply(channel: number, background: number, coverage: number) {
	return clampChannel((channel - background * (1 - coverage)) / coverage);
}

export async function removeArtBackground(
	bytes: Uint8Array,
): Promise<Uint8Array | null> {
	const { data, info } = await sharp(Buffer.from(bytes), { failOn: "error" })
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	const { width, height, channels } = info;
	if (channels !== 4 || width < 3 || height < 3) return null;

	const border = flatBorder(data, width, height);
	if (!border) return null;

	const background = luminance(border.r, border.g, border.b);
	// `null` quando o fundo não é branco nem preto: papel amarelado e foto
	// ficam como estão, senão a gente apaga justamente o traço.
	const light = background >= WHITE_FLOOR;
	if (!light && background > BLACK_CEIL) return null;

	// A tinta é o pixel mais distante do fundo. Usar a cor do próprio traço,
	// e não o preto puro, é o que mantém caneta azul e lápis com a cobertura
	// que eles têm no papel em vez de um traço lavado.
	let ink = light ? 255 : 0;
	for (let i = 0; i < data.length; i += 4) {
		if ((data[i + 3] ?? 0) === 0) continue;
		const lum = luminance(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
		if (light ? lum < ink : lum > ink) ink = lum;
	}
	const span = light ? background - ink : ink - background;
	// Só fundo, sem traço nenhum: apagar deixaria o bloco vazio no certificado.
	if (span < 1) return null;

	const out = Buffer.alloc(data.length);
	for (let i = 0; i < data.length; i += 4) {
		const r = data[i] ?? 0;
		const g = data[i + 1] ?? 0;
		const b = data[i + 2] ?? 0;
		const alpha = data[i + 3] ?? 0;
		const lum = luminance(r, g, b);
		const distance = light ? background - lum : lum - background;
		const coverage =
			distance < 0 ? 0 : distance > span ? 1 : distance / span;
		const next = Math.round(alpha * coverage);
		if (next <= 0) continue;
		out[i] = unpremultiply(r, border.r, coverage);
		out[i + 1] = unpremultiply(g, border.g, coverage);
		out[i + 2] = unpremultiply(b, border.b, coverage);
		out[i + 3] = next;
	}

	const png = await sharp(out, { raw: { width, height, channels: 4 } })
		.png({ compressionLevel: 9 })
		.toBuffer();
	return new Uint8Array(png);
}
