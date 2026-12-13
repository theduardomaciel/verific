// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NotifyIssuedCard } from "./notify-issued-card";

afterEach(cleanup);

const { notify, state } = vi.hoisted(() => ({
	notify: vi.fn(),
	state: { pending: 0, total: 0 },
}));

vi.mock("@/lib/trpc/react", () => ({
	trpc: {
		useUtils: () => ({
			listCertificates: { invalidate: vi.fn() },
			countPendingCertificateNotifications: { invalidate: vi.fn() },
		}),
		countPendingCertificateNotifications: {
			useQuery: () => ({ data: state, isPending: false }),
		},
		notifyIssuedCertificates: {
			useMutation: () => ({ mutate: notify, isPending: false }),
		},
	},
}));

describe("NotifyIssuedCard", () => {
	it("mostra quantas pessoas ainda não foram avisadas", () => {
		state.pending = 3;
		state.total = 10;
		render(<NotifyIssuedCard projectId="p1" filter={{ scope: "event" }} />);

		const text = document.body.textContent ?? "";
		expect(text).toContain("3 pessoas");
		expect(text).toContain("10 pessoas");
	});

	/**
	 * O e-mail sai para o titular e não volta atrás: a rodada só acontece
	 * depois da confirmação, com o número de pessoas na frente de quem
	 * confirma.
	 */
	it("só envia a rodada depois de confirmar", () => {
		state.pending = 3;
		state.total = 10;
		notify.mockClear();
		render(<NotifyIssuedCard projectId="p1" filter={{ scope: "event" }} />);

		fireEvent.click(screen.getByRole("button", { name: "Avisar 3" }));

		expect(screen.getByText("Enviar avisos")).toBeTruthy();
		expect(notify).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: "Enviar agora" }));

		// Os alvos são resolvidos no servidor a partir do filtro: repetir a
		// rodada não duplica e-mail.
		expect(notify).toHaveBeenCalledWith(
			expect.objectContaining({ projectId: "p1", scope: "event" }),
		);
		expect(notify.mock.calls[0]?.[0]).not.toHaveProperty("resend", true);
	});

	it("não oferece envio quando ninguém está pendente", () => {
		state.pending = 0;
		state.total = 4;
		render(<NotifyIssuedCard projectId="p1" filter={{ scope: "event" }} />);

		const button = screen.getByRole<HTMLButtonElement>("button", {
			name: "Nada a avisar",
		});
		expect(button.disabled).toBe(true);
	});
});
