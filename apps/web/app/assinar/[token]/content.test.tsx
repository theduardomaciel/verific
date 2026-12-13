// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SigningContent } from "./content";

afterEach(cleanup);

const handoff = vi.hoisted(() => ({
	status: "pending" as "pending" | "claimed" | "consumed" | "expired",
}));

const view = vi.hoisted(() => ({
	current: {
		state: "link" as "link" | "authenticated" | "signed",
		signerName: "Ana Souza",
		signerTitle: "Coordenação geral",
		signerRole: "coordenação",
		emailMasked: "a***@ufal.br",
		cpfMasked: null as string | null,
		eventName: "Semana de Extensão",
		expiresAt: null as string | null,
	},
}));

vi.mock("@/lib/trpc/react", () => ({
	trpc: {
		getSigningView: {
			useQuery: () => ({
				data: view.current,
				isPending: false,
				isError: false,
			}),
		},
		requestSignatureOtp: {
			// Simula o sucesso do pedido de código: é ele que faz o atalho do
			// celular sumir da tela.
			useMutation: (options: Record<string, unknown>) => {
				return {
					mutate: () =>
						(options.onSuccess as (value: unknown) => void)?.({
							emailMasked: "a***@ufal.br",
						}),
					isPending: false,
				};
			},
		},
		verifySignatureOtp: {
			useMutation: () => ({ mutate: vi.fn(), isPending: false }),
		},
		createSignatureHandoff: {
			useMutation: (options: Record<string, unknown>) => ({
				mutate: () =>
					(options.onSuccess as (value: unknown) => void)?.({
						code: "123456",
						handoffId: "handoff-1",
						deviceSecret: "segredo-do-aparelho",
					}),
				isPending: false,
			}),
		},
		pollSignatureHandoff: {
			useQuery: () => ({ data: { status: handoff.status } }),
		},
		submitSignature: {
			useMutation: () => ({ mutate: vi.fn(), isPending: false }),
		},
		useUtils: () => ({ getSigningView: { invalidate: vi.fn() } }),
	},
}));

// O passo da assinatura usa canvas e a lib de assinatura à mão: irrelevante
// para o que este teste mede, e caro de montar no jsdom.
vi.mock("@/components/certificates/signature-pad", () => ({
	SignaturePadInput: () => null,
	useTypedSignature: () => () => null,
}));

/**
 * O convite tem uma tela só, e nela o atalho para o celular aparece **uma**
 * vez. Antes ele era montado também dentro do passo do código, então a mesma
 * instrução e o mesmo botão apareciam duas vezes na mesma rolagem.
 */
describe("SigningContent", () => {
	beforeEach(() => {
		handoff.status = "pending";
	});

	it("mostra o atalho para o celular uma única vez antes da confirmação", () => {
		view.current.state = "link";

		render(<SigningContent token="token-do-convite" />);

		expect(
			screen.getAllByRole("heading", {
				name: "Prefere assinar no celular?",
			}),
		).toHaveLength(1);
		expect(
			screen.getAllByRole("button", { name: "Gerar QR code" }),
		).toHaveLength(1);
	});

	it("some com o atalho assim que o código é pedido", async () => {
		view.current.state = "link";

		render(<SigningContent token="token-do-convite" />);

		fireEvent.click(
			screen.getByRole("button", { name: "Receber código por e-mail" }),
		);

		await screen.findByLabelText("Código de confirmação");
		expect(
			screen.queryByRole("heading", {
				name: "Prefere assinar no celular?",
			}),
		).toBeNull();
	});

	it("tira o passo de confirmação quando a sessão vai para o celular", async () => {
		view.current.state = "link";
		handoff.status = "claimed";

		render(<SigningContent token="token-do-convite" />);

		fireEvent.click(screen.getByRole("button", { name: "Gerar QR code" }));

		expect(
			await screen.findByText("Convite transferido para o celular"),
		).toBeVisible();
		expect(
			screen.queryByRole("button", { name: "Receber código por e-mail" }),
		).toBeNull();
		expect(
			screen.queryByRole("heading", { name: "Confirme que é você" }),
		).toBeNull();
		expect(screen.queryByLabelText("Código de confirmação")).toBeNull();
	});

	it("não oferece a passagem depois que o código foi confirmado", () => {
		view.current.state = "authenticated";

		render(<SigningContent token="token-do-convite" />);

		expect(
			screen.queryByRole("heading", {
				name: "Prefere assinar no celular?",
			}),
		).toBeNull();
	});
});
