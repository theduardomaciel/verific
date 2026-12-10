import { randomUUID } from "node:crypto";
import sharp from "sharp";

import { storage } from "../lib/storage";

/**
 * Reencoda a arte do certificado para um JPEG otimizado (A4 paisagem,
 * até 3508 × 2480). O original fica no storage; a derivada é a usada nos
 * PDFs e no editor. PDFs de arte são mantidos como estão quando o sharp não
 * consegue rasterizar.
 */
export async function optimizeCertificateArtwork(input: {
	url: string;
	projectId: string;
}): Promise<{ url: string; pixels: { w: number; h: number } | null }> {
	const response = await fetch(input.url);
	if (!response.ok) {
		throw new Error(
			`Não foi possível baixar a arte (HTTP ${response.status}).`,
		);
	}
	const original = Buffer.from(await response.arrayBuffer());
	try {
		const pipeline = sharp(original)
			.rotate()
			.resize({
				width: 3508,
				height: 2480,
				fit: "inside",
				withoutEnlargement: true,
			})
			.jpeg({ quality: 88, mozjpeg: true });
		const output = await pipeline.toBuffer();
		const metadata = await sharp(output).metadata();
		const key = `certificate-artwork/${input.projectId}/${randomUUID()}.jpg`;
		await storage.putObject({
			key,
			bytes: new Uint8Array(output),
			contentType: "image/jpeg",
		});
		return {
			url: storage.getPublicUrl(key),
			pixels:
				metadata.width && metadata.height
					? { w: metadata.width, h: metadata.height }
					: null,
		};
	} catch {
		// PDF/vetor ou formato que o sharp não rasteriza: mantém o original.
		return { url: input.url, pixels: null };
	}
}
