// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { RequestReviewCard } from "./request-review-card";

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
	vi.stubGlobal("scrollIntoView", vi.fn());
});

const { submit, state } = vi.hoisted(() => ({
	submit: vi.fn(),
	state: {
		offer: {
			enrolled: true,
			notCountedActivities: [
				{
					activityId: "44444444-4444-4444-8444-444444444444",
					title: "Minicurso de Rust",
					workloadMinutes: 120,
				},
			],
		} as null | {
			enrolled: boolean;
			notCountedActivities: Array<{
				activityId: string;
				title: string;
				workloadMinutes: number;
			}>;
		},
	},
}));

vi.mock("@/lib/trpc/react", () => ({
	trpc: {
		useUtils: () => ({}),
		getMyCertificateOffer: {
			useQuery: () => ({
				data: state.offer,
				isPending: false,
				isError: false,
			}),
		},
		requestCertificateReview: {
			useMutation: () => ({ mutate: submit, isPending: false }),
		},
	},
}));

describe("RequestReviewCard", () => {
	it("aponta as atividades inscritas sem presença", () => {
		state.offer = {
			enrolled: true,
			notCountedActivities: [
				{
					activityId: "44444444-4444-4444-8444-444444444444",
					title: "Minicurso de Rust",
					workloadMinutes: 120,
				},
			],
		};
		render(<RequestReviewCard projectId="p1" />);

		expect(screen.getByText(/Minicurso de Rust/)).toBeTruthy();
	});

	it("não aparece para quem não está inscrito", () => {
		state.offer = { enrolled: false, notCountedActivities: [] };
		render(<RequestReviewCard projectId="p1" />);

		expect(
			screen.queryByText("Faltou alguma atividade na sua carga horária?"),
		).toBeNull();
	});

	/**
	 * Em "carga horária incorreta" a mensagem é o único conteúdo que a
	 * organização tem: sem ela o pedido não pode sair.
	 */
	it("exige a mensagem quando o motivo não aponta uma atividade", () => {
		state.offer = { enrolled: true, notCountedActivities: [] };
		submit.mockClear();
		render(<RequestReviewCard projectId="p1" />);

		fireEvent.click(
			screen.getByRole("button", { name: "Solicitar revisão" }),
		);
		fireEvent.click(screen.getByLabelText("Carga horária incorreta"));

		const send = screen.getByRole("button", { name: "Enviar pedido" });
		expect((send as HTMLButtonElement).disabled).toBe(true);
		expect(submit).not.toHaveBeenCalled();
	});

	it("envia o pedido com a atividade escolhida", () => {
		state.offer = {
			enrolled: true,
			notCountedActivities: [
				{
					activityId: "44444444-4444-4444-8444-444444444444",
					title: "Minicurso de Rust",
					workloadMinutes: 120,
				},
			],
		};
		submit.mockClear();
		render(<RequestReviewCard projectId="p1" />);

		fireEvent.click(
			screen.getByRole("button", { name: "Solicitar revisão" }),
		);
		fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));

		expect(submit).toHaveBeenCalledWith({
			projectId: "p1",
			reason: "missing_activity",
			activityId: "44444444-4444-4444-8444-444444444444",
			message: undefined,
		});
	});
});
