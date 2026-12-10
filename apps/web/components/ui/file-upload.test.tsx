// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FileUpload } from "@/components/ui/file-upload";

afterEach(cleanup);

function makeFile(name: string, type: string, size = 4): File {
	return new File([new Uint8Array(size)], name, { type });
}

function choose(input: HTMLInputElement, files: File[]) {
	Object.defineProperty(input, "files", {
		value: files,
		configurable: true,
	});
	fireEvent.change(input);
}

function inputElement(container: HTMLElement): HTMLInputElement {
	const input =
		container.querySelector<HTMLInputElement>('input[type="file"]');
	if (!input) throw new Error("input não encontrado");
	return input;
}

describe("FileUpload", () => {
	it("shows the technical hint and accepts a matching file", () => {
		const onFiles = vi.fn();
		const { container } = render(
			<FileUpload
				value={null}
				accept="image/png"
				description="PNG · até 2 MB"
				note="Fundo transparente"
				onFiles={onFiles}
			/>,
		);

		expect(screen.getByText("PNG · até 2 MB")).toBeInTheDocument();
		expect(screen.getByText("Fundo transparente")).toBeInTheDocument();

		choose(inputElement(container), [
			makeFile("assinatura.png", "image/png"),
		]);
		expect(onFiles).toHaveBeenCalledTimes(1);
	});

	it("reports a wrong format without emitting the file", () => {
		const onFiles = vi.fn();
		const onError = vi.fn();
		const { container } = render(
			<FileUpload
				value={null}
				accept="image/png"
				onFiles={onFiles}
				onError={onError}
			/>,
		);

		choose(inputElement(container), [makeFile("foto.jpg", "image/jpeg")]);
		expect(onFiles).not.toHaveBeenCalled();
		expect(onError).toHaveBeenCalledWith(
			expect.stringContaining("Formato não aceito"),
		);
	});

	it("reports an oversized file", () => {
		const onFiles = vi.fn();
		const onError = vi.fn();
		const { container } = render(
			<FileUpload
				value={null}
				accept="image/png"
				maxBytes={1024}
				onFiles={onFiles}
				onError={onError}
			/>,
		);

		choose(inputElement(container), [
			makeFile("arte.png", "image/png", 2048),
		]);
		expect(onFiles).not.toHaveBeenCalled();
		expect(onError).toHaveBeenCalledWith(
			expect.stringContaining("maior que"),
		);
	});

	it("rejects more than one file at once", () => {
		const onFiles = vi.fn();
		const onError = vi.fn();
		const { container } = render(
			<FileUpload
				value={null}
				accept="image/png"
				onFiles={onFiles}
				onError={onError}
			/>,
		);

		choose(inputElement(container), [
			makeFile("a.png", "image/png"),
			makeFile("b.png", "image/png"),
		]);
		expect(onFiles).not.toHaveBeenCalled();
		expect(onError).toHaveBeenCalledWith("Envie um arquivo por vez.");
	});

	it("accepts a dropped file on the empty zone", () => {
		const onFiles = vi.fn();
		render(
			<FileUpload
				value={null}
				accept="image/png"
				emptyTitle="Enviar arte"
				onFiles={onFiles}
			/>,
		);

		const zone = screen.getByRole("button", { name: "Enviar arte" });
		fireEvent.drop(zone, {
			dataTransfer: { files: [makeFile("arte.png", "image/png")] },
		});
		expect(onFiles).toHaveBeenCalledTimes(1);
	});

	it("renders the filled row and removes the file", async () => {
		const onRemove = vi.fn();
		render(
			<FileUpload
				value={{
					name: "arte.png",
					meta: "PNG · 3508 × 2480 px",
					href: "https://example.com/arte.png",
				}}
				accept="image/png"
				onFiles={() => {}}
				onRemove={onRemove}
			/>,
		);

		expect(screen.getByText("arte.png")).toBeInTheDocument();
		expect(screen.getByText("PNG · 3508 × 2480 px")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Ver" })).toHaveAttribute(
			"href",
			"https://example.com/arte.png",
		);

		await userEvent.click(screen.getByRole("button", { name: "Remover" }));
		expect(onRemove).toHaveBeenCalledOnce();
	});

	it("disables the empty zone", () => {
		render(
			<FileUpload
				value={null}
				accept="image/png"
				emptyTitle="Enviar arte"
				disabled
				onFiles={() => {}}
			/>,
		);

		expect(
			screen.getByRole("button", { name: "Enviar arte" }),
		).toHaveAttribute("aria-disabled", "true");
	});

	it("renders a non-blocking warning", () => {
		render(
			<FileUpload
				value={null}
				accept="image/png"
				description="PNG · até 5 MB"
				warning="Arte reduzida de 12 MB para 4,8 MB."
				onFiles={() => {}}
			/>,
		);

		expect(screen.getByRole("status")).toHaveTextContent(
			"Arte reduzida de 12 MB para 4,8 MB.",
		);
	});
});
