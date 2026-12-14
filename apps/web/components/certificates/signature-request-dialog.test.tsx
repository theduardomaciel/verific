// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";

import { SignatureRequestDialog } from "./signature-request-dialog";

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

const { create } = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("@/lib/trpc/react", () => ({
	trpc: {
		useUtils: () => ({
			listSignatureRequests: { invalidate: vi.fn() },
		}),
		createSignatureRequest: {
			useMutation: () => ({ mutate: create, isPending: false }),
		},
	},
}));

/**
 * O CPF do convite é a única evidência que o convite pode exibir para o
 * signatário se reconhecer, então ele não pode ser enviado pela metade nem com
 * dígito verificador errado: o servidor recusaria o convite inteiro e a
 * mensagem não apontaria o campo.
 */
describe("SignatureRequestDialog", () => {
	beforeEach(() => {
		create.mockReset();
	});

	function setup() {
		render(
			<SignatureRequestDialog
				open
				onOpenChange={vi.fn()}
				projectId="7c9f0b9e-0000-4000-8000-000000000000"
			/>,
		);
		const name = screen.getByLabelText("Nome");
		const email = screen.getByLabelText("E-mail");
		const cpf = screen.getByLabelText("CPF (opcional)");
		fireEvent.change(name, { target: { value: "Ana Souza" } });
		fireEvent.change(email, { target: { value: "ana@ufal.br" } });
		return {
			cpf,
			submit: screen.getByRole("button", { name: "Enviar convite" }),
		};
	}

	it("mascara o CPF enquanto digita e envia só os dígitos", () => {
		const { cpf, submit } = setup();

		fireEvent.change(cpf, { target: { value: "12345678909" } });

		expect(cpf).toHaveValue("123.456.789-09");

		fireEvent.click(submit);

		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({ signerCpf: "12345678909" }),
		);
	});

	it("envia sem CPF quando o campo fica vazio", () => {
		const { submit } = setup();

		fireEvent.click(submit);

		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({ signerCpf: undefined }),
		);
	});

	it("não deixa enviar com CPF incompleto", () => {
		const { cpf, submit } = setup();

		fireEvent.change(cpf, { target: { value: "12345" } });

		expect(screen.getByText("Informe os 11 dígitos do CPF.")).toBeVisible();
		expect(submit).toBeDisabled();
	});

	it("não deixa enviar com dígito verificador errado", () => {
		const { cpf, submit } = setup();

		fireEvent.change(cpf, { target: { value: "12345678900" } });

		expect(screen.getByText("CPF inválido.")).toBeVisible();
		expect(submit).toBeDisabled();
	});
});
