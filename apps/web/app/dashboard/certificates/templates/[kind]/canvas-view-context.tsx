"use client";

import { createContext, useContext } from "react";

import type { Viewport } from "@verific/document-editor";

const CanvasViewContext = createContext<Viewport | null>(null);

export const CanvasViewProvider = CanvasViewContext.Provider;

/** Viewport vivo do canvas (atualizado uma vez por frame). */
export function useCanvasView(): Viewport {
	const view = useContext(CanvasViewContext);
	if (!view) {
		throw new Error("useCanvasView deve ser usado dentro do canvas.");
	}
	return view;
}
