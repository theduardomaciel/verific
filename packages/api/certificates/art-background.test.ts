import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { removeArtBackground } from "./art-background";
import { invertArtBytes } from "./pdf";

/**
 * O fundo chapado do arquivo é o que aparece como caixa atrás da assinatura na
 * arte do certificado. O que precisa valer: moldura branca (ou preta) some, o
 * traço fica com a cor e a cobertura certas, e nada acontece com imagem que já
 * é transparente ou que não tem fundo chapado.
 */

/** PNG a partir de uma matriz de pixels RGBA (linha a linha). */
async function pngOf(
	pixels: number[][],
	width: number,
	height: number,
): Promise<Uint8Array> {
	const buffer = await sharp(Buffer.from(pixels.flat()), {
		raw: { width, height, channels: 4 },
	})
		.png()
		.toBuffer();
	return new Uint8Array(buffer);
}

async function pixelsOf(bytes: Uint8Array) {
	const { data, info } = await sharp(Buffer.from(bytes))
		.raw()
		.toBuffer({ resolveWithObject: true });
	return { data, width: info.width };
}

/** RGBA do pixel em (x, y). */
function at(data: Buffer, x: number, y: number, width: number): number[] {
	const i = (y * width + x) * 4;
	return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 0];
}

const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];
const CLEAR = [0, 0, 0, 0];
/** Traço de caneta azul: a cor do traço não é preto puro. */
const BLUE = [31, 61, 143, 255];
/** Pixel de borda: metade tinta azul, metade papel. */
const BLUE_EDGE = [143, 158, 199, 255];
/** Pixel de borda: metade tinta preta, metade papel. */
const GRAY_EDGE = [128, 128, 128, 255];

describe("removeArtBackground", () => {
	it("apaga o fundo branco e mantém o traço escuro", async () => {
		const source = await pngOf(
			[WHITE, WHITE, WHITE, WHITE, BLACK, WHITE, WHITE, WHITE, WHITE],
			3,
			3,
		);

		const cleared = await removeArtBackground(source);
		expect(cleared).not.toBeNull();

		const { data, width } = await pixelsOf(cleared as Uint8Array);
		expect(at(data, 0, 0, width)[3]).toBe(0);
		expect(at(data, 1, 1, width)).toEqual([0, 0, 0, 255]);
	});

	it("apaga o fundo preto e mantém o traço claro", async () => {
		const source = await pngOf(
			[BLACK, BLACK, BLACK, BLACK, WHITE, BLACK, BLACK, BLACK, BLACK],
			3,
			3,
		);

		const cleared = await removeArtBackground(source);
		expect(cleared).not.toBeNull();

		const { data, width } = await pixelsOf(cleared as Uint8Array);
		expect(at(data, 0, 0, width)[3]).toBe(0);
		expect(at(data, 1, 1, width)).toEqual([255, 255, 255, 255]);
	});

	it("borda antialiased vira meia cobertura com a cor do traço", async () => {
		const source = await pngOf(
			[
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				BLACK,
				GRAY_EDGE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
			],
			4,
			4,
		);

		const cleared = await removeArtBackground(source);
		const { data, width } = await pixelsOf(cleared as Uint8Array);

		const edge = at(data, 2, 1, width);
		expect(edge[3]).toBeGreaterThan(120);
		expect(edge[3]).toBeLessThan(136);
		// Sem desmultiplicar, a borda sairia cinza-claro e faria halo sobre
		// arte escura.
		expect(edge[0]).toBeLessThan(40);
	});

	it("mantém a cor da caneta azul com cobertura cheia", async () => {
		const source = await pngOf(
			[
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				BLUE,
				BLUE_EDGE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
				WHITE,
			],
			4,
			4,
		);

		const cleared = await removeArtBackground(source);
		const { data, width } = await pixelsOf(cleared as Uint8Array);

		// O traço é a cor mais distante do fundo: sai opaco e com a própria
		// cor, não com a metade da cobertura que a distância ao branco daria.
		expect(at(data, 1, 1, width)).toEqual([...BLUE.slice(0, 3), 255]);
		const edge = at(data, 2, 1, width);
		expect(edge[3]).toBeGreaterThan(120);
		expect(edge[3]).toBeLessThan(136);
		expect(edge[0]).toBeLessThan(40);
	});

	it("não mexe em imagem que já tem transparência na moldura", async () => {
		const source = await pngOf(
			[CLEAR, CLEAR, CLEAR, CLEAR, BLACK, CLEAR, CLEAR, CLEAR, CLEAR],
			3,
			3,
		);

		expect(await removeArtBackground(source)).toBeNull();
	});

	it("não mexe em moldura que não é branca nem preta", async () => {
		const beige = [232, 226, 208, 255];
		const source = await pngOf(
			[beige, beige, beige, beige, BLACK, beige, beige, beige, beige],
			3,
			3,
		);

		expect(await removeArtBackground(source)).toBeNull();
	});

	it("não apaga quando o arquivo é só o fundo", async () => {
		const source = await pngOf(
			[WHITE, WHITE, WHITE, WHITE, WHITE, WHITE, WHITE, WHITE, WHITE],
			3,
			3,
		);

		expect(await removeArtBackground(source)).toBeNull();
	});

	it("limpar antes de inverter troca só o traço, não o fundo", async () => {
		const source = await pngOf(
			[WHITE, WHITE, WHITE, WHITE, BLACK, WHITE, WHITE, WHITE, WHITE],
			3,
			3,
		);

		// É a ordem do renderer: fundo vira transparência primeiro, e o
		// `tone: "invert"` depois. Invertendo antes, o branco do papel viraria
		// preto opaco e a "limpeza" não teria mais o que apagar.
		const cleared = await removeArtBackground(source);
		const inverted = await invertArtBytes(cleared as Uint8Array);

		const { data, width } = await pixelsOf(inverted);
		expect(at(data, 0, 0, width)[3]).toBe(0);
		expect(at(data, 1, 1, width)).toEqual([255, 255, 255, 255]);
	});
});
