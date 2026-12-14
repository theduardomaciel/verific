// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { IssueCertificatesDialog } from "./issue-certificates-dialog";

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

const base = {
	open: true,
	onOpenChange: vi.fn(),
	count: 3,
	documentLabel: "o certificado do total do evento",
	notify: true,
	onNotifyChange: vi.fn(),
	requiresClosureAcknowledgement: false,
	closureAcknowledged: false,
	onClosureAcknowledgedChange: vi.fn(),
	onConfirm: vi.fn(),
};

describe("IssueCertificatesDialog", () => {
	it("diz quantas pessoas recebem e qual documento", () => {
		render(<IssueCertificatesDialog {...base} />);

		expect(document.body.textContent).toContain(
			"3 pessoas recebem o certificado do total do evento.",
		);
	});

	it("deixa emitir direto quando o total não fecha nada", () => {
		const onConfirm = vi.fn();
		render(<IssueCertificatesDialog {...base} onConfirm={onConfirm} />);

		fireEvent.click(
			screen.getByRole("button", { name: "Emitir 3 certificados" }),
		);

		expect(onConfirm).toHaveBeenCalled();
	});

	/**
	 * Emitir o total é definitivo para quem recebe: sem o aceite, a
	 * confirmação não emite.
	 */
	it("segura a emissão do total até o aceite", () => {
		const onConfirm = vi.fn();
		const onClosureAcknowledgedChange = vi.fn();
		render(
			<IssueCertificatesDialog
				{...base}
				requiresClosureAcknowledgement
				onConfirm={onConfirm}
				onClosureAcknowledgedChange={onClosureAcknowledgedChange}
			/>,
		);

		const confirm = screen.getByRole<HTMLButtonElement>("button", {
			name: "Emitir 3 certificados",
		});
		expect(confirm.disabled).toBe(true);

		fireEvent.click(screen.getByRole("checkbox"));
		expect(onClosureAcknowledgedChange).toHaveBeenCalledWith(true);
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it("libera a emissão do total com o aceite dado", () => {
		render(
			<IssueCertificatesDialog
				{...base}
				requiresClosureAcknowledgement
				closureAcknowledged
			/>,
		);

		const confirm = screen.getByRole<HTMLButtonElement>("button", {
			name: "Emitir 3 certificados",
		});
		expect(confirm.disabled).toBe(false);
	});

	it("deixa desmarcar o aviso por e-mail", () => {
		const onNotifyChange = vi.fn();
		render(
			<IssueCertificatesDialog
				{...base}
				onNotifyChange={onNotifyChange}
			/>,
		);

		fireEvent.click(screen.getByRole("switch"));
		expect(onNotifyChange).toHaveBeenCalledWith(false);
	});
});
