// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { IssueCertificateCard } from "./issue-certificate-card";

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

const { issue, state } = vi.hoisted(() => ({
	issue: vi.fn(),
	state: { offer: null as unknown },
}));

vi.mock("@/lib/trpc/react", () => ({
	trpc: {
		useUtils: () => ({
			getMyCertificateOffer: { invalidate: vi.fn() },
			getMyCertificates: { invalidate: vi.fn() },
			getMyCertificateData: { invalidate: vi.fn() },
		}),
		getMyCertificateOffer: {
			useQuery: () => ({
				data: state.offer,
				isPending: false,
				isError: false,
			}),
		},
		getMyCertificateData: {
			useQuery: () => ({
				data: {
					enrolled: true,
					holderName: "Ana Paula",
					formVersionId: "v1",
					fields: [],
					sections: [],
				},
				isPending: false,
				isError: false,
			}),
		},
		issueMyCertificate: {
			useMutation: () => ({ mutate: issue, isPending: false }),
		},
		confirmMyCertificateData: {
			useMutation: () => ({ mutate: vi.fn(), isPending: false }),
		},
	},
}));

function offer(over: Record<string, unknown> = {}) {
	return {
		enrolled: true,
		holderName: "Ana Paula",
		event: {
			id: "p1",
			name: "Semana de Computação",
			isArchived: true,
			issuanceMode: "on_demand",
		},
		options: [
			{
				kind: "participant",
				scope: "event",
				activityId: null,
				activityTitle: null,
				label: "Total do evento",
				workloadMinutes: 150,
				eligible: true,
				reason: null,
				supersedes: 0,
				closesOtherOptions: false,
			},
			{
				kind: "participant",
				scope: "reception",
				activityId: null,
				activityTitle: null,
				label: "Participação no evento",
				workloadMinutes: 30,
				eligible: false,
				reason: "Já possui este certificado.",
				supersedes: 0,
				closesOtherOptions: false,
			},
		],
		totalMinutes: 150,
		receptionMinutes: 30,
		receptionNeedsActivity: false,
		minimumWorkload: {
			enabled: false,
			minutes: 0,
			missingMinutes: null,
		},
		notCountedActivities: [],
		...over,
	};
}

describe("IssueCertificateCard", () => {
	it("não aparece quando a organização é quem emite", () => {
		state.offer = offer({
			event: {
				id: "p1",
				name: "Semana de Computação",
				isArchived: true,
				issuanceMode: "organizer",
			},
		});
		render(<IssueCertificateCard projectId="p1" />);

		expect(screen.queryByText("Seu certificado")).toBeNull();
	});

	it("não aparece para quem não está inscrito", () => {
		state.offer = offer({ enrolled: false, options: [] });
		render(<IssueCertificateCard projectId="p1" />);

		expect(screen.queryByText("Seu certificado")).toBeNull();
	});

	it("lista as opções, bloqueia as inelegíveis e mostra o motivo", () => {
		state.offer = offer();
		render(<IssueCertificateCard projectId="p1" />);

		expect(
			screen.getByText(/Total do evento · 2 horas e 30 minutos/),
		).toBeTruthy();
		expect(screen.getByText("Já possui este certificado.")).toBeTruthy();
		expect(
			screen.getByLabelText(/Participação no evento/, {
				selector: "button",
			}),
		).toBeDisabled();
	});

	/**
	 * O documento é definitivo: emitir sempre passa pela conferência. Se este
	 * teste quebrar, alguém passou a emitir sem o titular ver os dados.
	 */
	it("só emite depois de confirmar os dados", () => {
		state.offer = offer();
		issue.mockClear();
		render(<IssueCertificateCard projectId="p1" />);

		fireEvent.click(
			screen.getByLabelText(/Total do evento/, { selector: "button" }),
		);
		fireEvent.click(screen.getByText("Conferir dados e emitir"));

		expect(screen.getByText("Confira seus dados")).toBeTruthy();
		expect(issue).not.toHaveBeenCalled();
	});

	it("separa o documento oficial das partes", () => {
		state.offer = offer();
		render(<IssueCertificateCard projectId="p1" />);

		expect(screen.getByText("Documento oficial")).toBeTruthy();
		expect(screen.getByText("Cobre o evento inteiro")).toBeTruthy();
		expect(screen.getByText("Partes do evento")).toBeTruthy();
	});

	/**
	 * Emitir o total fecha as outras opções: a confirmação explícita é o que
	 * evita perder os certificados por atividade sem perceber.
	 */
	it("só libera a emissão do total depois da confirmação", () => {
		state.offer = offer({
			options: [
				{
					kind: "participant",
					scope: "event",
					activityId: null,
					activityTitle: null,
					label: "Total do evento",
					workloadMinutes: 150,
					eligible: true,
					reason: null,
					supersedes: 2,
					closesOtherOptions: true,
				},
			],
		});
		render(<IssueCertificateCard projectId="p1" />);

		fireEvent.click(
			screen.getByLabelText(/Total do evento/, { selector: "button" }),
		);
		const submit = screen.getByRole<HTMLButtonElement>("button", {
			name: "Conferir dados e emitir",
		});
		expect(submit.disabled).toBe(true);

		fireEvent.click(
			screen.getByLabelText(
				/Entendo que, ao emitir o total do evento, não poderei emitir/,
			),
		);
		expect(submit.disabled).toBe(false);
	});

	it("explica a carga mínima que falta", () => {
		state.offer = offer({
			totalMinutes: 150,
			minimumWorkload: {
				enabled: true,
				minutes: 300,
				missingMinutes: 150,
			},
		});
		render(<IssueCertificateCard projectId="p1" />);

		expect(
			screen.getByText(/Faltam 2 horas e 30 minutos para a carga mínima/),
		).toBeTruthy();
	});
});
