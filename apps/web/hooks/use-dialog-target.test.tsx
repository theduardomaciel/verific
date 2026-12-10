// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useDialogTarget } from "@/hooks/use-dialog-target";

interface Item {
	id: string;
}

describe("useDialogTarget", () => {
	it("starts closed without a target", () => {
		const { result } = renderHook(() => useDialogTarget<Item>());

		expect(result.current.open).toBe(false);
		expect(result.current.target).toBeNull();
	});

	it("opens with the selected target and keeps it while closing", () => {
		const { result } = renderHook(() => useDialogTarget<Item>());

		act(() => result.current.openWith({ id: "a" }));
		expect(result.current.open).toBe(true);
		expect(result.current.target).toEqual({ id: "a" });

		act(() => result.current.onOpenChange(false));
		expect(result.current.open).toBe(false);
		expect(result.current.target).toEqual({ id: "a" });
	});

	it("replaces the target when reopened for another item", () => {
		const { result } = renderHook(() => useDialogTarget<Item>());

		act(() => result.current.openWith({ id: "a" }));
		act(() => result.current.close());
		act(() => result.current.openWith({ id: "b" }));

		expect(result.current.open).toBe(true);
		expect(result.current.target).toEqual({ id: "b" });
	});
});
