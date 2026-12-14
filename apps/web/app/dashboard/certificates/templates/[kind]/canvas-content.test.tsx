// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { certificateTemplateElementSchema } from "@verific/drizzle/certificate-template";

import { CanvasContent, type CanvasSignaturePreview } from "./canvas-content";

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
	imageUrl: "",
	signatureId,
	showSignerName: true,
	showSignerTitle: true,
	showSignerTimestamp: true,
	showSignerEvidence: true,
});

function draw(
	previews: Map<string, CanvasSignaturePreview>,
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

const signedUrl = "https://storage.example/assinatura.png?sig=abc";

const remote = new Map([
	[
		signatureId,
		{
			name: "Ana Souza",
			title: "Coordenação geral",
			remote: true,
			imageUrl: signedUrl,
		},
	],
]);

const organizer = new Map([
	[
		signatureId,
		{
			name: "Ana Souza",
			title: "Coordenação geral",
			remote: false,
			imageUrl: signedUrl,
		},
	],
]);

describe("prévia do bloco de assinatura", () => {
	it("desenha a arte resolvida no servidor", () => {
		const container = draw(remote);
		expect(container.querySelector("image")?.getAttribute("href")).toBe(
			signedUrl,
		);
		expect(container.textContent ?? "").toContain("Ana Souza");
	});

	it("imprime nome, cargo, instante e método da assinatura coletada por link", () => {
		const text = draw(remote).textContent ?? "";
		expect(text).toContain("Ana Souza");
		expect(text).toContain("Coordenação geral");
		expect(text).toContain("Assinado eletronicamente em");
		expect(text).toContain("Token por e-mail");
	});

	it("não promete linha de assinatura para PNG colado no painel", () => {
		const text = draw(organizer).textContent ?? "";
		expect(text).toContain("Ana Souza");
		expect(text).not.toContain("Assinado eletronicamente");
		expect(text).not.toContain("Token por e-mail");
	});

	it("sem arte resolvida, a legenda preenche a caixa sozinha", () => {
		const container = draw(new Map(), { signatureId: undefined });
		expect(container.querySelector("image")).toBeNull();
		expect(container.textContent ?? "").toContain("Nome do signatário");
	});

	it("respeita os interruptores de legenda do painel", () => {
		const text =
			draw(remote, {
				showSignerName: false,
				showSignerTitle: false,
				showSignerTimestamp: false,
				showSignerEvidence: false,
			}).textContent ?? "";
		expect(text).not.toContain("Ana Souza");
		expect(text).not.toContain("Coordenação geral");
	});

	it("divide o bloco como o PDF: imagem em cima, legenda nos 42% de baixo", () => {
		const container = draw(remote);
		const comLegenda = Number(
			container.querySelector("image")?.getAttribute("height"),
		);
		const semLegenda = Number(
			draw(remote, {
				showSignerName: false,
				showSignerTitle: false,
				showSignerTimestamp: false,
				showSignerEvidence: false,
			})
				.querySelector("image")
				?.getAttribute("height"),
		);
		expect(comLegenda / semLegenda).toBeCloseTo(0.58, 2);
	});

	it("sem legenda, a arte ocupa o bloco inteiro", () => {
		const container = draw(remote, {
			showSignerName: false,
			showSignerTitle: false,
			showSignerTimestamp: false,
			showSignerEvidence: false,
		});
		expect(container.querySelector("image")).not.toBeNull();
		expect(container.textContent ?? "").not.toContain("Ana Souza");
	});

	it("nasce com a legenda desligada", () => {
		const { container } = render(
			<svg>
				<CanvasContent
					elements={[
						certificateTemplateElementSchema.parse({
							id: "nova",
							type: "signature",
							x: 0.1,
							y: 0.6,
							w: 0.25,
							h: 0.12,
							signatureId,
						}),
					]}
					measure={measure}
					unit={0.001}
					signaturePreviews={remote}
				/>
			</svg>,
		);
		const text = container.textContent ?? "";
		expect(text).not.toContain("Ana Souza");
		expect(container.querySelector("image")).not.toBeNull();
	});
});

describe("encaixe da arte", () => {
	const aspect = (container: HTMLElement) =>
		container.querySelector("image")?.getAttribute("preserveAspectRatio");

	it("nasce inteira, sem deformar a proporção", () => {
		expect(aspect(draw(remote))).toBe("xMidYMid meet");
	});

	it("preenche a caixa recortando o excedente", () => {
		expect(aspect(draw(remote, { fit: "cover" }))).toBe("xMidYMid slice");
	});

	it("deforma só quando a organização escolhe", () => {
		expect(aspect(draw(remote, { fit: "stretch" }))).toBe("none");
	});

	it("vale também para imagens", () => {
		const { container } = render(
			<svg>
				<CanvasContent
					elements={[
						certificateTemplateElementSchema.parse({
							id: "logo",
							type: "image",
							x: 0.1,
							y: 0.1,
							w: 0.2,
							h: 0.1,
							imageUrl: "https://storage.example/logo.png",
						}),
					]}
					measure={measure}
					unit={0.001}
				/>
			</svg>,
		);
		expect(aspect(container)).toBe("xMidYMid meet");
	});
});

describe("peso explícito no canvas", () => {
	it("pinta cada trecho com a face pedida", () => {
		const { container } = render(
			<svg>
				<CanvasContent
					elements={[
						certificateTemplateElementSchema.parse({
							id: "texto",
							type: "text",
							x: 0.1,
							y: 0.1,
							w: 0.8,
							h: 0.1,
							family: "Poppins",
							weight: 400,
							fontSizePt: 20,
							content: "{300}leve{/} firme",
						}),
					]}
					measure={measure}
					unit={0.001}
				/>
			</svg>,
		);
		const weights = [...container.querySelectorAll("tspan")].map((node) =>
			node.getAttribute("font-weight"),
		);
		expect(weights).toContain("300");
		expect(weights).toContain("400");
	});
});
