"use client";

import { Eye, EyeOff, Lock, Trash2, Unlock } from "lucide-react";

import type { CertificateTemplateElement } from "@verific/drizzle/certificate-template";

import { Button } from "@/components/ui/button";

import { InlineTextEditor } from "@/components/template-editor/inline-text-editor";
import type { PlaceholderOption } from "@/components/template-editor/placeholder-suggestions";

import { certificateOverlayGeometry } from "@/lib/certificates/canvas-geometry";

import { useCanvasView } from "./canvas-view-context";

/**
 * Barra de ações e editor inline ancorados no elemento selecionado.
 * Consome o viewport vivo do canvas via contexto, então acompanha pan/zoom
 * sem re-renderizar a página do editor.
 */
export function SelectionActionsOverlay({
	selected,
	editingElement,
	placeholders,
	onToggleEnabled,
	onToggleLocked,
	onRemove,
	onTextChange,
	onCloseEditing,
}: {
	selected: CertificateTemplateElement | null;
	editingElement: CertificateTemplateElement | null;
	placeholders: PlaceholderOption[];
	onToggleEnabled: (element: CertificateTemplateElement) => void;
	onToggleLocked: (element: CertificateTemplateElement) => void;
	onRemove: (element: CertificateTemplateElement) => void;
	onTextChange: (
		element: CertificateTemplateElement,
		value: string,
		options?: { historyBoundary?: boolean },
	) => void;
	onCloseEditing: () => void;
}) {
	const view = useCanvasView();
	const selectedGeometry = selected
		? certificateOverlayGeometry(selected, view)
		: null;
	const editingGeometry = editingElement
		? certificateOverlayGeometry(editingElement, view)
		: null;

	return (
		<>
			{selected && selectedGeometry && !editingElement ? (
				<div
					data-canvas-ui
					className="bg-background/95 absolute z-20 flex items-center gap-0.5 rounded-md border p-1 shadow-md"
					style={{
						left: `calc(${selectedGeometry.left} + ${selectedGeometry.width} / 2)`,
						top: selectedGeometry.top,
						transform: "translate(-50%, calc(-100% - 16px))",
					}}
					onPointerDown={(event) => event.stopPropagation()}
				>
					<Button
						type="button"
						size="icon-sm"
						variant="ghost"
						title={
							selected.enabled
								? "Ocultar elemento"
								: "Mostrar elemento"
						}
						aria-label={
							selected.enabled
								? "Ocultar elemento"
								: "Mostrar elemento"
						}
						onClick={() => onToggleEnabled(selected)}
					>
						{selected.enabled ? (
							<Eye className="size-4" />
						) : (
							<EyeOff className="size-4" />
						)}
					</Button>
					<Button
						type="button"
						size="icon-sm"
						variant={selected.locked ? "secondary" : "ghost"}
						className={
							selected.locked ? "text-primary size-8" : "size-8"
						}
						aria-pressed={selected.locked}
						title={
							selected.locked
								? "Desbloquear elemento"
								: "Bloquear elemento"
						}
						aria-label={
							selected.locked
								? "Desbloquear elemento"
								: "Bloquear elemento"
						}
						onClick={() => onToggleLocked(selected)}
					>
						{selected.locked ? (
							<Lock className="size-4" />
						) : (
							<Unlock className="size-4" />
						)}
					</Button>
					<Button
						type="button"
						size="icon-sm"
						variant="ghost"
						className="text-destructive"
						title={
							selected.locked
								? "Desbloqueie para remover"
								: "Remover elemento"
						}
						aria-label="Remover elemento"
						disabled={selected.locked}
						onClick={() => onRemove(selected)}
					>
						<Trash2 className="size-4" />
					</Button>
				</div>
			) : null}
			{editingElement && editingGeometry ? (
				<div data-canvas-ui className="contents">
					<InlineTextEditor
						key={editingElement.id}
						className="absolute z-30"
						style={{
							left: editingGeometry.left,
							top: editingGeometry.top,
							width: editingGeometry.width,
						}}
						height={editingGeometry.minHeight}
						fontSize={editingGeometry.fontSizeCqw}
						fontFamily={editingElement.family || "Poppins"}
						fontWeight={editingElement.weight}
						lineHeight={editingElement.lineHeight}
						color={editingElement.color}
						textAlign={editingElement.align}
						value={
							editingElement.type === "text"
								? editingElement.content
								: (editingElement.message ?? "")
						}
						onChange={(value, options) =>
							onTextChange(editingElement, value, options)
						}
						onClose={onCloseEditing}
						placeholders={placeholders}
					/>
				</div>
			) : null}
		</>
	);
}
