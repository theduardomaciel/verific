// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { NotifyCertificateDialog } from "./notify-certificate-dialog";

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

const target = {
	userId: "u1",
	issuanceBatchId: "b1",
	holderName: "Maria Souza",
	notified: false,
};

describe("NotifyCertificateDialog", () => {
	it("diz para quem vai o primeiro aviso", () => {
		render(
			<NotifyCertificateDialog
				open
				onOpenChange={vi.fn()}
				certificate={target}
				onConfirm={vi.fn()}
			/>,
		);

		expect(screen.getByText("Avisar por e-mail")).toBeTruthy();
		expect(document.body.textContent).toContain("Maria Souza");
	});

	it("trata o segundo envio como reenvio", () => {
		render(
			<NotifyCertificateDialog
				open
				onOpenChange={vi.fn()}
				certificate={{ ...target, notified: true }}
				onConfirm={vi.fn()}
			/>,
		);

		expect(screen.getByText("Avisar de novo")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Reenviar" })).toBeTruthy();
	});

	it("só confirma pelo botão do diálogo", () => {
		const onConfirm = vi.fn();
		const onOpenChange = vi.fn();
		render(
			<NotifyCertificateDialog
				open
				onOpenChange={onOpenChange}
				certificate={target}
				onConfirm={onConfirm}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
		expect(onConfirm).not.toHaveBeenCalled();
		expect(onOpenChange).toHaveBeenCalledWith(false);

		fireEvent.click(screen.getByRole("button", { name: "Enviar aviso" }));
		expect(onConfirm).toHaveBeenCalledWith(target);
	});
});
