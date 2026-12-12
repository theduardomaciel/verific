// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { certificateTemplateElementSchema } from "@verific/drizzle/certificate-template";

import { CanvasContent } from "./canvas-content";

import type { CertificateMeasure } from "@/lib/certificates/text-measure";

afterEach(() => {
	document.body.innerHTML = "";
});

/** Métricas grosseiras: a prévia não precisa de fonte real para ser conferida. */
const measure: CertificateMeasure = Object.assign(
	(text: string, _family: string, _weight: number, sizePt: number) =>
		text.length * sizePt * 0.5,
	{ metrics: () => ({ ascent: 0.75, descent: 0.25 }) },
);

const signatureId = "0f8f6a9d-4f4b-4c1e-9d0a-2b9c3f6b1a11";

const element = certificateTemplateElementSchema.parse({
	id: "assinatura",
	type: "signature",
	x: 0.1,
	y: 0.6,
	w: 0.3,
	h: 0.12,
	imageUrl: "https://storage.example/assinatura.png",
	signatureId,
});

function draw(
	previews: Map<
		string,
		{ name: string; title: string | null; remote: boolean }
	>,
	overrides: Record<string, unknown> = {},
) {
	const { container } = render(
		<svg>
			<CanvasContent
				elements={[
					certificateTemplateElementSchema.parse({
						...element,
						...overrides,
					}),
				]}
				measure={measure}
				unit={0.001}
				signaturePreviews={previews}
			/>
		</svg>,
	);
	return container;
}

const remote = new Map([
	[
		signatureId,
		{ name: "Ana Souza", title: "Coordenação geral", remote: true },
	],
]);

const organizer = new Map([
	[
		signatureId,
		{ name: "Ana Souza", title: "Coordenação geral", remote: false },
	],
]);

describe("prévia do bloco de assinatura", () => {
	it("desenha a imagem da biblioteca dentro do bloco", () => {
		const container = draw(remote);
		const image = container.querySelector("image");
		expect(image?.getAttribute("href")).toBe(
			"https://storage.example/assinatura.png",
		);
	});

	it("reserva 42% da altura para a legenda e imprime nome, cargo, instante e método", () => {
		const container = draw(remote);
		const image = container.querySelector("image");
		const withCaption = Number(image?.getAttribute("height"));
		const full = Number(
			draw(remote, {
				showSignerName: false,
				showSignerTitle: false,
				showSignerTimestamp: false,
				showSignerEvidence: false,
			})
				.querySelector("image")
				?.getAttribute("height"),
		);
		// Mesma proporção que o renderer aplica no PDF (58% imagem, 42% legenda).
		expect(withCaption / full).toBeCloseTo(0.58, 2);

		const text = container.textContent ?? "";
		expect(text).toContain("Ana Souza");
		expect(text).toContain("Coordenação geral");
		expect(text).toContain("Assinado eletronicamente em");
		expect(text).toContain("Token por e-mail");
	});

	it("não promete linha de assinatura para PNG colado no painel", () => {
		const container = draw(organizer);
		const text = container.textContent ?? "";
		expect(text).toContain("Ana Souza");
		expect(text).not.toContain("Assinado eletronicamente");
		expect(text).not.toContain("Token por e-mail");
	});

	it("sem legenda, a assinatura usa a altura inteira do bloco", () => {
		const container = draw(remote, {
			showSignerName: false,
			showSignerTitle: false,
			showSignerTimestamp: false,
			showSignerEvidence: false,
		});
		const image = container.querySelector("image");
		const withCaption = Number(
			draw(remote).querySelector("image")?.getAttribute("height"),
		);
		expect(Number(image?.getAttribute("height"))).toBeGreaterThan(
			withCaption,
		);
		expect(container.textContent ?? "").not.toContain("Ana Souza");
	});

	it("inverte a arte quando o contraste está em invert", () => {
		const container = draw(remote, { tone: "invert" });
		expect(
			container.querySelector("image")?.getAttribute("style"),
		).toContain("invert");
	});
});
