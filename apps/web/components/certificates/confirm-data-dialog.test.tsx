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
			useMutation: () => ({ mutate: confirmData, isPending: false }),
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
const certificateData = {
	enrolled: true,
	holderName: "Ana Paula",
	formVersionId: "v1",
	sections: [{ id: "s1", title: "Dados", order: 0, visibilityRule: null }],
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

function renderDialog() {
	state.data = certificateData;
	return render(
		<ConfirmDataDialog projectId="p1" open onOpenChange={vi.fn()} />,
	);
}

describe("ConfirmDataDialog", () => {
	it("mostra o nome da inscrição e o campo novo preenchível", () => {
		renderDialog();

		expect(screen.getByDisplayValue("Ana Paula")).toBeTruthy();
		expect(screen.getByText("Da sua inscrição: Ana Paula")).toBeTruthy();
		expect(screen.getByLabelText(/CPF/)).toBeTruthy();
	});

	it("mostra como somente leitura o que o titular não pode alterar", () => {
		renderDialog();

		expect(
			screen.getByText("Já registrado (só a organização altera)"),
		).toBeTruthy();
		expect(screen.getByText("UFAL")).toBeTruthy();
	});

	it("envia nome e respostas ao confirmar", async () => {
		confirmData.mockClear();
		renderDialog();

		fireEvent.change(screen.getByLabelText(/CPF/), {
			target: { value: "12345678900" },
		});
		// O Radix renderiza o diálogo em portal, fora do container do render.
		const form = document.querySelector("form");
		expect(form).toBeTruthy();
		fireEvent.submit(form!);

		await waitFor(() => expect(confirmData).toHaveBeenCalledTimes(1));
		expect(confirmData.mock.calls[0]?.[0]).toMatchObject({
			projectId: "p1",
			name: "Ana Paula",
			answers: { cpf: "12345678900" },
		});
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
