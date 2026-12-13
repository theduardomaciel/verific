"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import SignaturePad from "signature_pad";

import { Button } from "@/components/ui/button";

/**
 * Assinatura manuscrita no canvas.
 *
 * `signature_pad` cuida de PointerEvents, HiDPI e suavização; o que ele não dá
 * é acessibilidade — desenhar é um gesto (WCAG 2.5.1) e não existe equivalente
 * de teclado. Por isso o componente só cuida do traço: o formulário oferece, ao
 * lado, digitar o nome e enviar uma imagem. As três rotas produzem o mesmo PNG.
 *
 * O traço sai em PNG com fundo transparente: preto sobre alpha é o que o
 * certificado compõe sobre a arte, sem a caixa branca em volta.
 */

export interface SignaturePadHandle {
	/** PNG em data URL, ou `null` quando o canvas está vazio. */
	toDataUrl: () => string | null;
	clear: () => void;
}

interface SignaturePadInputProps {
	disabled?: boolean;
	onStrokeChange?: (hasStroke: boolean) => void;
	registerHandle?: (handle: SignaturePadHandle | null) => void;
}

export function SignaturePadInput({
	disabled,
	onStrokeChange,
	registerHandle,
}: SignaturePadInputProps) {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const padRef = useRef<SignaturePad | null>(null);
	const [hasStroke, setHasStroke] = useState(false);
	const labelId = useId();
	const hintId = useId();

	// Os callbacks ficam em refs para o efeito não reiniciar a cada render do
	// pai — reiniciar apagaria o traço no meio da assinatura.
	const callbacks = useRef({ onStrokeChange, registerHandle });
	// Sincroniza depois do render: escrever no ref durante o render é o que o
	// lint barra, e aqui não há pressa — o canvas só lê no próximo evento.
	useEffect(() => {
		callbacks.current = { onStrokeChange, registerHandle };
	});

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;

		const pad = new SignaturePad(canvas, {
			backgroundColor: "rgba(0,0,0,0)",
			penColor: "rgb(17, 17, 17)",
			minWidth: 0.8,
			maxWidth: 2.6,
		});
		padRef.current = pad;

		const report = () => {
			const next = !pad.isEmpty();
			setHasStroke(next);
			callbacks.current.onStrokeChange?.(next);
		};
		pad.addEventListener("endStroke", report);
		pad.addEventListener("beforeClear", () => {
			setHasStroke(false);
			callbacks.current.onStrokeChange?.(false);
		});

		// Nitidez: o canvas precisa de backing store em CSS pixels ×
		// devicePixelRatio, senão o traço sai borrado no PDF a 300 DPI.
		const resize = () => {
			const ratio = Math.max(window.devicePixelRatio || 1, 1);
			const { width, height } = canvas.getBoundingClientRect();
			if (width === 0 || height === 0) return;
			canvas.width = width * ratio;
			canvas.height = height * ratio;
			canvas.getContext("2d")?.scale(ratio, ratio);
			pad.clear();
		};
		resize();
		const observer = new ResizeObserver(resize);
		observer.observe(canvas);

		callbacks.current.registerHandle?.({
			toDataUrl: () =>
				pad.isEmpty() ? null : pad.toDataURL("image/png"),
			clear: () => pad.clear(),
		});

		return () => {
			observer.disconnect();
			pad.off();
			padRef.current = null;
			callbacks.current.registerHandle?.(null);
		};
	}, []);

	return (
		<div className="flex flex-col gap-2">
			<span id={labelId} className="text-sm font-medium">
				Desenhe sua assinatura
			</span>
			<div className="bg-card relative overflow-hidden rounded-md border">
				<canvas
					ref={canvasRef}
					aria-labelledby={labelId}
					aria-describedby={hintId}
					role="img"
					// No tema escuro o traço é invertido só na tela: o canvas
					// continua com tinta escura sobre transparente, que é o PNG
					// que o certificado compõe sobre a arte. Mexer na cor do
					// traço aqui produziria uma assinatura invisível no PDF.
					className="h-40 w-full touch-none dark:invert"
					style={{ touchAction: "none" }}
				/>
				{!hasStroke ? (
					<span className="text-muted-foreground pointer-events-none absolute inset-0 flex items-center justify-center text-sm">
						Assine aqui com o dedo ou o mouse
					</span>
				) : null}
			</div>
			<div className="flex items-center justify-between gap-2">
				<p id={hintId} className="text-muted-foreground text-xs">
					Não consegue desenhar? Digite seu nome ou envie uma imagem
					abaixo.
				</p>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					disabled={disabled || !hasStroke}
					onClick={() => padRef.current?.clear()}
				>
					Limpar
				</Button>
			</div>
		</div>
	);
}

/**
 * Digitar o nome como assinatura.
 *
 * Alternativa de teclado ao canvas: renderiza o nome em fonte cursiva num
 * canvas transparente e devolve o mesmo PNG. Não é assinatura manuscrita e não
 * finge ser — o bloco do certificado mostra "assinado eletronicamente", que é o
 * que de fato aconteceu.
 */
export function useTypedSignature() {
	const canvas = useRef<HTMLCanvasElement | null>(null);

	const render = useCallback((name: string): string | null => {
		const trimmed = name.trim();
		if (!trimmed) return null;
		const width = 1200;
		const height = 400;
		const element = canvas.current ?? document.createElement("canvas");
		canvas.current = element;
		element.width = width;
		element.height = height;
		const context = element.getContext("2d");
		if (!context) return null;
		context.clearRect(0, 0, width, height);
		context.fillStyle = "rgb(17, 17, 17)";
		context.font =
			"italic 128px 'Brush Script MT', 'Segoe Script', cursive";
		context.textAlign = "center";
		context.textBaseline = "middle";
		context.fillText(trimmed.slice(0, 60), width / 2, height / 2);
		return element.toDataURL("image/png");
	}, []);

	return render;
}
