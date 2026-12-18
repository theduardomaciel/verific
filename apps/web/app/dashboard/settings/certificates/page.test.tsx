// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import CertificateSettingsPage from "./page";

afterEach(() => {
	cleanup();
	state.activities = [];
});

beforeAll(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe = vi.fn();
			unobserve = vi.fn();
			disconnect = vi.fn();
		},
	);
	vi.stubGlobal("scrollIntoView", vi.fn());
});

const { state } = vi.hoisted(() => ({
	state: {
		sealed: true,
		activities: [] as Array<{
			id: string;
			name: string;
			workload: number | null;
			sessions: never[];
		}>,
	},
}));

vi.mock("@/lib/trpc/react", () => ({
	trpc: {
		useUtils: () => ({
			getCertificateSettings: { invalidate: vi.fn() },
			getCertificateSeal: { invalidate: vi.fn() },
		}),
		getCertificateSettings: {
			useQuery: () => ({
				data: {
					settings: {
						issuance: { mode: "on_demand" },
						reception: {
							mode: "periods",
							fixedMinutesPerDay: 30,
							periods: [
								{
									id: "manha",
									label: "Manhã",
									start: "08:00",
									end: "12:00",
									minutes: 30,
								},
							],
							requiresActivity: true,
						},
						minimumWorkload: {
							enabled: true,
							minutes: 600,
							notify: true,
						},
						speakerMode: "per_activity",
						monitorMode: "per_activity",
						overlapPolicy: "block",
					},
					seal: {
						sealed: state.sealed,
						certificateCount: 3,
						sealedAt: "2026-12-01T12:00:00.000Z",
					},
				},
				isPending: false,
				isError: false,
			}),
		},
		updateCertificateSettings: {
			useMutation: () => ({ mutate: vi.fn(), isPending: false }),
		},
		reopenCertificationSeal: {
			useMutation: () => ({ mutate: vi.fn(), isPending: false }),
		},
		listCertificateActivities: {
			useQuery: () => ({
				data: state.activities,
				isPending: false,
				isError: false,
			}),
		},
		getCertificateFieldOptions: {
			useQuery: () => ({
				data: {
					version: { id: "v1", version: 1 },
					fields: [
						{ key: "curso", label: "Curso", type: "text" },
						{ key: "cpf", label: "CPF", type: "text" },
					],
				},
				isPending: false,
				isError: false,
			}),
		},
	},
}));

vi.mock("@/components/dashboard/dashboard-context", () => ({
	useDashboard: () => ({
		projectId: "22222222-2222-4222-8222-222222222222",
	}),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

/**
 * O `fieldset disabled` não chega nos controles do Radix: eles só ficam
 * desabilitados com a própria prop. Sem isso a organização consegue abrir o
 * select e trocar uma regra selada — o servidor recusa, mas o controle
 * precisa dizer a mesma coisa antes do clique.
 */
/** Controles do cartão daquele título. */
function card(title: string) {
	const heading = screen.getByText(title);
	const element = heading.closest('[data-slot="card"]');
	if (!element) throw new Error(`cartão "${title}" não encontrado`);
	return within(element as HTMLElement);
}

function isDisabled(element: HTMLElement) {
	return element.hasAttribute("disabled");
}

describe("CertificateSettingsPage seal", () => {
	it("desabilita os controles das regras seladas", () => {
		state.sealed = true;
		render(<CertificateSettingsPage />);

		expect(isDisabled(card("Quem emite").getByRole("combobox"))).toBe(true);
		expect(
			isDisabled(
				card("Crédito de participação no evento").getAllByRole(
					"switch",
				)[0]!,
			),
		).toBe(true);
		expect(
			isDisabled(card("Carga mínima").getAllByRole("switch")[0]!),
		).toBe(true);
		expect(
			isDisabled(
				card("Certificados por atividade").getAllByRole("combobox")[0]!,
			),
		).toBe(true);
	});

	it("deixa editável o que não entra no selo", () => {
		state.sealed = true;
		render(<CertificateSettingsPage />);

		const issuer = card("Emissor");
		expect(issuer.getAllByRole("combobox").length).toBeGreaterThan(0);
		for (const select of issuer.getAllByRole("combobox")) {
			expect(isDisabled(select)).toBe(false);
		}
		for (const input of issuer.getAllByRole("textbox")) {
			expect(isDisabled(input)).toBe(false);
		}
		// A verificação pública não entra no selo: o seletor do nome e o de cada
		// campo do formulário continuam abertos depois da primeira emissão.
		for (const select of card("Verificação pública").getAllByRole(
			"combobox",
		)) {
			expect(isDisabled(select)).toBe(false);
		}
	});

	it("mantém o salvar em uma barra presa no rodapé", () => {
		state.sealed = true;
		render(<CertificateSettingsPage />);

		const save = screen.getByRole<HTMLButtonElement>("button", {
			name: "Salvar configurações",
		});
		expect(save.closest(".sticky")).toBeTruthy();
		expect(screen.getByText("Tudo salvo até aqui.")).toBeTruthy();
		// Sem alteração não há o que salvar.
		expect(save.disabled).toBe(true);
	});

	it("avisa que há alteração não salva", () => {
		state.sealed = true;
		render(<CertificateSettingsPage />);

		const institution = card("Emissor").getAllByRole("textbox")[0]!;
		fireEvent.change(institution, { target: { value: "UFAL" } });

		expect(
			screen.getByText("Você tem alterações não salvas."),
		).toBeTruthy();
		expect(
			screen.getByRole<HTMLButtonElement>("button", {
				name: "Salvar configurações",
			}).disabled,
		).toBe(false);
	});

	/**
	 * Estado intermediário inválido (aqui, exigir carga mínima sem minutos)
	 * ainda precisa liberar o salvar: é o servidor que valida, e o botão
	 * travado esconderia o erro.
	 */
	it("libera o salvar em estado intermediário", () => {
		state.sealed = false;
		render(<CertificateSettingsPage />);

		const toggles = card("Carga mínima").getAllByRole("switch");
		fireEvent.click(toggles[0]!);

		expect(
			screen.getByRole<HTMLButtonElement>("button", {
				name: "Salvar configurações",
			}).disabled,
		).toBe(false);
	});

	it("libera os controles antes do primeiro certificado", () => {
		state.sealed = false;
		render(<CertificateSettingsPage />);

		expect(isDisabled(card("Quem emite").getByRole("combobox"))).toBe(
			false,
		);
		expect(
			isDisabled(
				card("Crédito de participação no evento").getAllByRole(
					"switch",
				)[0]!,
			),
		).toBe(false);
	});
});

describe("CertificateSettingsPage documentos do titular", () => {
	it("deixa os escopos abertos no modo pelo titular", () => {
		state.sealed = false;
		render(<CertificateSettingsPage />);

		const switches = card("Documentos do titular").getAllByRole("switch");
		expect(switches).toHaveLength(3);
		expect(switches.every((element) => !isDisabled(element))).toBe(true);
	});

	/** Um evento sem nenhum documento liberado é um convite sem saída. */
	it("não deixa o titular sem nenhum documento", () => {
		state.sealed = false;
		render(<CertificateSettingsPage />);

		const switches = card("Documentos do titular").getAllByRole("switch");
		fireEvent.click(switches[0]!);
		fireEvent.click(switches[1]!);

		expect(isDisabled(switches[2]!)).toBe(true);
	});
});

describe("CertificateSettingsPage campos da conferência", () => {
	it("não marca nenhum campo por padrão", () => {
		state.sealed = false;
		render(<CertificateSettingsPage />);

		const checkboxes = card("Campos da conferência").getAllByRole(
			"checkbox",
		);
		expect(checkboxes).toHaveLength(2);
		expect(
			checkboxes.every(
				(checkbox) => checkbox.getAttribute("aria-checked") === "false",
			),
		).toBe(true);
	});

	/** Escolher o que o titular corrige não mexe em regra selada. */
	it("deixa liberar campos com a emissão selada", () => {
		state.sealed = true;
		render(<CertificateSettingsPage />);

		const [, cpf] = card("Campos da conferência").getAllByRole("checkbox");
		fireEvent.click(cpf!);

		expect(
			screen.getByText("Você tem alterações não salvas."),
		).toBeTruthy();
	});
});

/**
 * A lista sempre abriu com tudo marcado: restringir o documento por atividade
 * custava desmarcar uma a uma. A caixa do cabeçalho marca e desmarca o que a
 * lista mostra, e o estado dela acompanha a seleção.
 */
describe("CertificateSettingsPage atividades que emitem", () => {
	it("desmarca e remarca a lista inteira de uma vez", () => {
		state.sealed = false;
		state.activities = [
			{
				id: "44444444-4444-4444-8444-444444444444",
				name: "Minicurso de Rust",
				workload: 2,
				sessions: [],
			},
			{
				id: "55555555-5555-4555-8555-555555555555",
				name: "Palestra de abertura",
				workload: 1,
				sessions: [],
			},
		];
		render(<CertificateSettingsPage />);

		const lista = card("Certificados por atividade");
		const [todas, primeira] = lista.getAllByRole("checkbox");
		expect(todas?.getAttribute("aria-checked")).toBe("true");
		expect(primeira?.getAttribute("aria-checked")).toBe("true");

		fireEvent.click(todas!);
		expect(todas?.getAttribute("aria-checked")).toBe("false");
		expect(primeira?.getAttribute("aria-checked")).toBe("false");

		fireEvent.click(todas!);
		expect(primeira?.getAttribute("aria-checked")).toBe("true");
	});
});
