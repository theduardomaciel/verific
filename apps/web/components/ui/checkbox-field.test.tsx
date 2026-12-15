import { useState } from "react";

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CheckboxField } from "./checkbox-field";

afterEach(cleanup);

/** Uma caixa controlada, como nas telas: o valor vive no pai. */
function Field({
	initial = false,
	disabled,
	onChange,
}: {
	initial?: boolean;
	disabled?: boolean;
	onChange?: (checked: boolean) => void;
}) {
	const [checked, setChecked] = useState(initial);
	return (
		<CheckboxField
			id="teste"
			checked={checked}
			disabled={disabled}
			onCheckedChange={(next) => {
				onChange?.(next);
				setChecked(next);
			}}
		>
			Aceitar os termos
		</CheckboxField>
	);
}

describe("CheckboxField", () => {
	it("marca ao clicar no texto do rótulo", () => {
		const onChange = vi.fn();
		render(<Field onChange={onChange} />);

		fireEvent.click(screen.getByText("Aceitar os termos"));

		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith(true);
		expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe(
			"true",
		);
	});

	/** O clique no botão não passa pelo rótulo: nada de alternar duas vezes. */
	it("marca ao clicar na caixa", () => {
		const onChange = vi.fn();
		render(<Field onChange={onChange} />);

		fireEvent.click(screen.getByRole("checkbox"));

		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith(true);
	});

	it("não marca quando desabilitada", () => {
		const onChange = vi.fn();
		render(<Field disabled onChange={onChange} />);

		fireEvent.click(screen.getByText("Aceitar os termos"));

		expect(onChange).not.toHaveBeenCalled();
	});

	/** Dicas e links dentro do rótulo têm o próprio alvo. */
	it("ignora o clique num botão dentro do rótulo", () => {
		const onChange = vi.fn();
		render(
			<CheckboxField
				id="teste"
				checked={false}
				onCheckedChange={onChange}
			>
				Prazo{" "}
				<button type="button" aria-label="Por que este prazo">
					?
				</button>
			</CheckboxField>,
		);

		fireEvent.click(
			screen.getByRole("button", { name: "Por que este prazo" }),
		);

		expect(onChange).not.toHaveBeenCalled();
	});
});
