import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { invertArtBytes } from "./pdf";

/**
 * O `tone: "invert"` do modelo existe porque metade das artes de certificado é
 * escura e a assinatura é tinta preta. O que o renderer precisa garantir é
 * exatamente isto: o traço troca de cor e o que era transparente continua
 * transparente — inverter o alfa transformaria o PNG numa caixa branca opaca.
 */
async function pngFromRaw(raw: Buffer): Promise<Uint8Array> {
	const buffer = await sharp(raw, {
		raw: { width: 2, height: 1, channels: 4 },
	})
		.png()
		.toBuffer();
	return new Uint8Array(buffer);
}

async function pixelsOf(bytes: Uint8Array) {
	const { data, info } = await sharp(Buffer.from(bytes))
		.raw()
		.toBuffer({ resolveWithObject: true });
	return { data, channels: info.channels };
}

describe("invertArtBytes", () => {
	it("troca preto por branco e mantém a transparência", async () => {
		// Pixel 0: preto opaco (traço). Pixel 1: transparente (fundo).
		const source = await pngFromRaw(
			Buffer.from([0, 0, 0, 255, 0, 0, 0, 0]),
		);

		const { data, channels } = await pixelsOf(await invertArtBytes(source));

		expect(channels).toBe(4);
		expect([...data.subarray(0, 4)]).toEqual([255, 255, 255, 255]);
		expect(data[7]).toBe(0);
	});

	it("devolve PNG mesmo quando a entrada é JPEG", async () => {
		const jpeg = await sharp({
			create: {
				width: 2,
				height: 1,
				channels: 3,
				background: { r: 0, g: 0, b: 0 },
			},
		})
			.jpeg()
			.toBuffer();

		const inverted = await invertArtBytes(new Uint8Array(jpeg));

		// Assinatura de PNG nos primeiros bytes.
		expect([...inverted.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
	});
});
