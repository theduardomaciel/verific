// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ConfirmDataDialog } from "./confirm-data-dialog";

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

const { confirmData, state } = vi.hoisted(() => ({
	confirmData: vi.fn(),
	state: { data: null as unknown },
}));

vi.mock("@/lib/trpc/react", () => ({
	trpc: {
		useUtils: () => ({
			getMyCertificateData: { invalidate: vi.fn() },
			getMyCertificateOffer: { invalidate: vi.fn() },
		}),
		getMyCertificateData: {
			useQuery: () => ({
				data: state.data,
				isPending: false,
				isError: false,
			}),
		},
		confirmMyCertificateData: {
			// O diálogo grava no segundo passo e só ali: o `onSuccess` vem nas
			// opções do `mutate`, não nas do hook.
			useMutation: () => ({
				mutate: (
					input: {
						name?: string;
						answers?: Record<string, unknown>;
					},
					options?: { onSuccess?: () => void },
				) => {
					confirmData(input);
					options?.onSuccess?.();
				},
				isPending: false,
			}),
		},
	},
}));

const field = (over: Record<string, unknown>) => ({
	id: "f-1",
	formVersionId: "v1",
	projectId: "p1",
	sectionId: "s1",
	key: "cpf",
	label: "CPF",
	type: "text",
	required: false,
	options: null,
	allowOther: false,
	validation: null,
	isVisible: true,
	isActive: true,
	editableAfterSignup: false,
	helpText: null,
	halfWidth: false,
	order: 0,
	createdAt: new Date("2026-10-01T12:00:00.000Z"),
	value: null,
	answeredBefore: false,
	fillable: true,
	...over,
});

/**
 * O caso real desta tela: campo obrigatório criado depois da inscrição, sem
 * `editableAfterSignup`, e um campo já respondido que o titular não pode mexer.
 */
function certificateData() {
	return {
		enrolled: true,
		holderName: "Ana Paula",
		formVersionId: "v1",
		sections: [
			{ id: "s1", title: "Dados", order: 0, visibilityRule: null },
		],
		fields: [
			field({ id: "f-cpf", key: "cpf", label: "CPF", required: true }),
			field({
				id: "f-inst",
				key: "instituicao",
				label: "Instituição",
				value: "UFAL",
				answeredBefore: true,
				fillable: false,
				order: 1,
			}),
		],
	};
}

function renderDialog(onConfirmed?: () => void) {
	state.data = certificateData();
	return render(
		<ConfirmDataDialog
			projectId="p1"
			open
			onOpenChange={vi.fn()}
			onConfirmed={onConfirmed}
		/>,
	);
}

function renderDialogWith(over: Partial<ReturnType<typeof certificateData>>) {
	state.data = { ...certificateData(), ...over };
	return render(
		<ConfirmDataDialog projectId="p1" open onOpenChange={vi.fn()} />,
	);
}

/** O Radix renderiza o diálogo em portal, fora do container do render. */
function submitStep() {
	// O CPF nasce vazio e é obrigatório: sem ele a validação não deixa avançar.
	fireEvent.change(screen.getByLabelText(/CPF/), {
		target: { value: "12345678900" },
	});
	const form = document.querySelector("form");
	expect(form).toBeTruthy();
	fireEvent.submit(form!);
}

describe("ConfirmDataDialog", () => {
	it("mostra o nome da inscrição e o campo novo preenchível", () => {
		renderDialog();

		expect(screen.getByDisplayValue("Ana Paula")).toBeTruthy();
		// O valor registrado fica no placeholder: limpar o campo o devolve.
		expect(screen.getByPlaceholderText("Ana Paula")).toBeTruthy();
		expect(screen.getByLabelText(/CPF/)).toBeTruthy();
	});

	/**
	 * A organização escolhe no cartão de certificados o que o titular ainda
	 * pode corrigir. O que ficou de fora não vira campo nem entra na segunda
	 * olhada, que fica só com o que ele pode alterar.
	 */
	it("não abre como campo o que a organização não liberou", () => {
		renderDialog();

		expect(screen.queryByLabelText(/Instituição/)).toBeNull();
		expect(screen.queryByText("UFAL")).toBeNull();
	});

	/** O primeiro passo não escreve: ele só leva à revisão. */
	it("não grava nada ao conferir", async () => {
		confirmData.mockClear();
		renderDialog();

		submitStep();

		expect(await screen.findByText("Confirme a emissão")).toBeTruthy();
		expect(confirmData).not.toHaveBeenCalled();
	});

	it("grava nome e respostas ao confirmar a emissão", async () => {
		confirmData.mockClear();
		renderDialog(vi.fn());

		submitStep();
		await screen.findByText("Confirme a emissão");
		fireEvent.click(
			screen.getByRole("button", { name: "Emitir certificado" }),
		);

		await waitFor(() => expect(confirmData).toHaveBeenCalledTimes(1));
		expect(confirmData.mock.calls[0]?.[0]).toMatchObject({
			projectId: "p1",
			name: "Ana Paula",
			answers: { cpf: "12345678900" },
		});
	});

	it("leva ao segundo passo, sem nenhum campo, com o que foi preenchido", async () => {
		renderDialog();

		submitStep();

		expect(await screen.findByText("Confirme a emissão")).toBeTruthy();
		// O valor vem do rascunho do formulário: ainda não houve escrita.
		expect(screen.getByText("12345678900")).toBeTruthy();
		expect(screen.queryAllByRole("textbox")).toHaveLength(0);
		expect(screen.queryByRole("combobox")).toBeNull();
	});

	/**
	 * O que ele não podia corrigir não entra na segunda olhada: a conferência
	 * fica só com o que ele acabou de informar.
	 */
	it("não repete no segundo passo o campo que o titular não edita", async () => {
		renderDialog();

		submitStep();

		await screen.findByText("Confirme a emissão");
		expect(screen.queryByText("UFAL")).toBeNull();
	});

	/** Gravar e emitir saem do mesmo clique, na ordem certa. */
	it("só grava e emite no segundo passo", async () => {
		const onConfirmed = vi.fn();
		const order: string[] = [];
		confirmData.mockImplementation(() => order.push("grava"));
		onConfirmed.mockImplementation(() => order.push("emite"));
		renderDialog(onConfirmed);

		submitStep();
		await screen.findByText("Confirme a emissão");
		expect(onConfirmed).not.toHaveBeenCalled();

		fireEvent.click(
			screen.getByRole("button", { name: "Emitir certificado" }),
		);
		await waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(1));
		expect(order).toEqual(["grava", "emite"]);
	});

	it("dá para voltar e corrigir antes de emitir", async () => {
		renderDialog();

		submitStep();
		await screen.findByText("Confirme a emissão");

		fireEvent.click(screen.getByRole("button", { name: "Voltar" }));

		// Voltar não descarta o rascunho.
		expect(screen.getByDisplayValue("Ana Paula")).toBeTruthy();
		expect(screen.getByDisplayValue("12345678900")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Continuar" })).toBeTruthy();
	});

	/** No perfil do evento não há emissão: o segundo passo grava e encerra. */
	it("grava e encerra quando não há emissão a disparar", async () => {
		const onOpenChange = vi.fn();
		confirmData.mockClear();
		state.data = certificateData();
		render(
			<ConfirmDataDialog
				projectId="p1"
				open
				onOpenChange={onOpenChange}
			/>,
		);

		submitStep();
		fireEvent.click(
			await screen.findByRole("button", { name: "Concluir" }),
		);

		await waitFor(() => expect(confirmData).toHaveBeenCalledTimes(1));
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("explica quando a pessoa não está inscrita", () => {
		state.data = {
			enrolled: false,
			holderName: null,
			formVersionId: null,
			fields: [],
			sections: [],
		};
		render(
			<ConfirmDataDialog projectId="p1" open onOpenChange={vi.fn()} />,
		);

		expect(
			screen.getByText(/Você não está inscrito neste evento/),
		).toBeTruthy();
	});
});

describe("ConfirmDataDialog títulos de seção", () => {
	/**
	 * `groupFieldsBySection` devolve todas as seções do formulário, inclusive
	 * as que ficaram sem campo preenchível. Sem filtrar, o diálogo abria com o
	 * título "Dados da inscrição" e nada embaixo.
	 */
	it("não deixa título de seção sem campo", () => {
		renderDialogWith({
			fields: [
				field({
					id: "f-inst",
					key: "instituicao",
					label: "Instituição",
					value: "UFAL",
					answeredBefore: true,
					fillable: false,
				}),
			],
		});

		expect(screen.queryByText("Dados")).toBeNull();
		expect(screen.getByDisplayValue("Ana Paula")).toBeTruthy();
	});

	/** Uma seção só não distingue nada: o título repetiria o do diálogo. */
	it("esconde o título quando existe uma seção apenas", () => {
		renderDialog();

		expect(screen.getByLabelText(/CPF/)).toBeTruthy();
		expect(screen.queryByText("Dados")).toBeNull();
	});

	it("mostra os títulos quando há mais de uma seção", () => {
		renderDialogWith({
			sections: [
				{ id: "s1", title: "Dados", order: 0, visibilityRule: null },
				{ id: "s2", title: "Curso", order: 1, visibilityRule: null },
			],
			fields: [
				field({
					id: "f-cpf",
					key: "cpf",
					label: "CPF",
					required: true,
				}),
				field({
					id: "f-turno",
					key: "turno",
					label: "Turno",
					sectionId: "s2",
					order: 1,
				}),
			],
		});

		expect(screen.getByText("Dados")).toBeTruthy();
		expect(screen.getByText("Curso")).toBeTruthy();
	});
});
