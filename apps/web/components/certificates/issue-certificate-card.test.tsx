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
			useMutation: () => ({
				mutate: issue,
				mutateAsync: issue,
				isPending: false,
			}),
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
				eligibility: "eligible",
				reason: null,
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
				eligibility: "already_issued",
				reason: "Já possui este certificado.",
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

		expect(screen.queryByText("Seus certificados")).toBeNull();
	});

	it("não aparece para quem não está inscrito", () => {
		state.offer = offer({ enrolled: false, options: [] });
		render(<IssueCertificateCard projectId="p1" />);

		expect(screen.queryByText("Seus certificados")).toBeNull();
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
		fireEvent.click(screen.getByText("Emitir certificado"));

		expect(screen.getByText("Confira seus dados")).toBeTruthy();
		expect(issue).not.toHaveBeenCalled();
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
					eligibility: "eligible",
					reason: null,
					closesOtherOptions: true,
				},
			],
		});
		render(<IssueCertificateCard projectId="p1" />);

		fireEvent.click(
			screen.getByLabelText(/Total do evento/, { selector: "button" }),
		);
		const submit = screen.getByRole<HTMLButtonElement>("button", {
			name: "Emitir certificado",
		});
		expect(submit.disabled).toBe(true);

		fireEvent.click(
			screen.getByLabelText(
				/Entendo que, ao emitir o total do evento, não poderei emitir/,
			),
		);
		expect(submit.disabled).toBe(false);
	});

	/**
	 * Depois de emitido o total não há mais nada a confirmar: o aviso e o aceite
	 * do fechamento não podem continuar na tela como se ainda fosse possível
	 * escolher.
	 */
	it("não pede a confirmação do fechamento depois do total emitido", () => {
		state.offer = offer({
			options: [
				{
					kind: "participant",
					scope: "event",
					activityId: null,
					activityTitle: null,
					label: "Total do evento",
					workloadMinutes: 150,
					eligible: false,
					eligibility: "already_issued",
					reason: "Já possui este certificado.",
					closesOtherOptions: true,
				},
			],
		});
		render(<IssueCertificateCard projectId="p1" />);

		fireEvent.click(
			screen.getByLabelText(/Total do evento/, { selector: "button" }),
		);

		expect(
			screen.queryByLabelText(
				/Entendo que, ao emitir o total do evento, não poderei emitir/,
			),
		).toBeNull();
		expect(
			screen.queryByText(/Este certificado cobre toda a sua/),
		).toBeNull();
	});
});
