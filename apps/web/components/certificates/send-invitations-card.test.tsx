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
		render(<SendInvitationsCard projectId="p1" />);

		// Os três números ficam em linhas com texto próprio; comparar o
		// conteúdo do cartão evita depender de como cada linha é quebrada.
		const text = document.body.textContent ?? "";
		expect(text).toContain("12 pessoas");
		expect(text).toContain("3 pessoas");
		expect(text).toContain("5 pessoas");
	});

	it("não deixa convidar quando ninguém pode emitir", () => {
		state.counts = { eligible: 0, alreadyIssued: 4, ineligible: 2 };
		render(<SendInvitationsCard projectId="p1" />);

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
		render(<SendInvitationsCard projectId="p1" />);

		fireEvent.click(screen.getByRole("button", { name: "Convidar" }));

		expect(screen.getByText("Enviar convites")).toBeTruthy();
		expect(send).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: "Enviar agora" }));

		expect(send).toHaveBeenCalledWith({ projectId: "p1" });
	});

	it("explica por que não dá para convidar fora do modo sob demanda", () => {
		state.counts = { eligible: 0, alreadyIssued: 0, ineligible: 0 };
		state.error =
			"Este evento emite pela organização; não há convite a enviar.";
		render(<SendInvitationsCard projectId="p1" />);

		expect(
			screen.getByText(
				"Este evento emite pela organização; não há convite a enviar.",
			),
		).toBeTruthy();
		state.error = null;
	});
});
