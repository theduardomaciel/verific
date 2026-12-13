// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { SendInvitationsCard } from "./send-invitations-card";

afterEach(cleanup);

beforeAll(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe = vi.fn();
			unobserve = vi.fn();
			disconnect = vi.fn();
		},
	);
});

const { send, state } = vi.hoisted(() => ({
	send: vi.fn(),
	state: {
		counts: { eligible: 0, alreadyIssued: 0, ineligible: 0 },
		error: null as string | null,
	},
}));

vi.mock("@/lib/trpc/react", () => ({
	trpc: {
		useUtils: () => ({
			getCertificateInvitationPreview: { invalidate: vi.fn() },
		}),
		getCertificateInvitationPreview: {
			useQuery: () =>
				state.error
					? {
							data: undefined,
							isPending: false,
							isError: true,
							error: { message: state.error },
						}
					: {
							data: { counts: state.counts },
							isPending: false,
							isError: false,
						},
		},
		sendCertificateInvitations: {
			useMutation: () => ({ mutate: send, isPending: false }),
		},
	},
}));

describe("SendInvitationsCard", () => {
	it("mostra quantos convites sairiam", () => {
		state.counts = { eligible: 12, alreadyIssued: 3, ineligible: 5 };
		render(<SendInvitationsCard projectId="p1" issuanceMode="on_demand" />);

		// Os três números ficam em linhas com texto próprio; comparar o
		// conteúdo do cartão evita depender de como cada linha é quebrada.
		const text = document.body.textContent ?? "";
		expect(text).toContain("12 pessoas");
		expect(text).toContain("3 pessoas");
		expect(text).toContain("5 pessoas");
	});

	it("não deixa convidar quando ninguém pode emitir", () => {
		state.counts = { eligible: 0, alreadyIssued: 4, ineligible: 2 };
		render(<SendInvitationsCard projectId="p1" issuanceMode="on_demand" />);

		const button = screen.getByRole<HTMLButtonElement>("button", {
			name: "Nada a convidar",
		});
		expect(button.disabled).toBe(true);
	});

	/**
	 * O envio é irreversível (sai e-mail para todo mundo): só acontece depois
	 * da confirmação, com os números na frente de quem confirma.
	 */
	it("só envia depois de confirmar", () => {
		state.counts = { eligible: 12, alreadyIssued: 3, ineligible: 5 };
		send.mockClear();
		render(<SendInvitationsCard projectId="p1" issuanceMode="on_demand" />);

		fireEvent.click(screen.getByRole("button", { name: "Convidar" }));

		expect(screen.getByText("Enviar convites")).toBeTruthy();
		expect(send).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: "Enviar agora" }));

		expect(send).toHaveBeenCalledWith({ projectId: "p1" });
	});

	it("explica por que não dá para convidar fora do modo sob demanda", () => {
		state.counts = { eligible: 0, alreadyIssued: 0, ineligible: 0 };
		render(<SendInvitationsCard projectId="p1" issuanceMode="organizer" />);

		// A aba é permanente: em vez do erro de pré-condição da API, o cartão
		// diz o motivo e leva para onde o modo é escolhido.
		expect(document.body.textContent).toContain(
			"disponível apenas para eventos que emitem sob demanda",
		);
		expect(screen.queryByRole("button", { name: "Convidar" })).toBeNull();
		expect(
			screen.getByRole("link", { name: "Definir quem emite" }),
		).toBeTruthy();
	});

	it("mostra o erro da prévia quando a falha não é o modo", () => {
		state.counts = { eligible: 0, alreadyIssued: 0, ineligible: 0 };
		state.error = "Você não tem permissão para gerenciar certificados.";
		render(<SendInvitationsCard projectId="p1" issuanceMode="on_demand" />);

		expect(
			screen.getByText(
				"Você não tem permissão para gerenciar certificados.",
			),
		).toBeTruthy();
		state.error = null;
	});
});
