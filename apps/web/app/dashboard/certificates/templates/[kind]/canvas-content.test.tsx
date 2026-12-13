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
	it("não busca a arte: o bloco é texto, sem imagem", () => {
		const container = draw(remote);
		expect(container.querySelector("image")).toBeNull();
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

	it("mostra o espaço reservado quando o bloco ainda não tem assinatura", () => {
		const text =
			draw(new Map(), { signatureId: undefined }).textContent ?? "";
		expect(text).toContain("Nome do signatário");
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

	it("usa a caixa inteira, sem reservar faixa para a imagem", () => {
		const comLegenda = draw(remote).querySelector("text");
		expect(comLegenda?.getAttribute("y")).toBe("0");
	});

	it("sem legenda, marca onde a assinatura entra em vez de sumir", () => {
		const container = draw(remote, {
			showSignerName: false,
			showSignerTitle: false,
			showSignerTimestamp: false,
			showSignerEvidence: false,
		});
		expect(container.textContent ?? "").toContain("Assinatura");
		expect(container.textContent ?? "").not.toContain("Ana Souza");
		expect(container.querySelector("rect")).not.toBeNull();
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
		expect(text).toContain("Assinatura");
		expect(text).not.toContain("Ana Souza");
	});
});
