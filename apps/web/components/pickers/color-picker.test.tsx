// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ColorPicker } from "./color-picker";

describe("ColorPicker", () => {
	it("aplica a cor no modo live e no Confirmar", () => {
		const onChange = vi.fn();
		render(<ColorPicker color="#111111" onChange={onChange} live />);

		fireEvent.click(screen.getByRole("button"));
		const input = screen.getByDisplayValue("#111111");
		fireEvent.change(input, { target: { value: "#ff0000" } });
		expect(onChange).toHaveBeenCalledWith("#ff0000");

		onChange.mockClear();
		fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
		expect(onChange).toHaveBeenCalledWith("#ff0000");
	});
});
