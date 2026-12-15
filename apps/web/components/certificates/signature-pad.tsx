"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import { Maximize2, Minimize2, RotateCw } from "lucide-react";
import SignaturePad from "signature_pad";

import { Button } from "@/components/ui/button";

import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import { rescaleStrokes } from "./signature-stroke";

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
 *
 * A área de desenho muda de tamanho por dois motivos: o layout (a barra do
 * navegador aparece) e o botão "Ampliar", que ocupa a janela inteira e, no
 * Chrome do Android, entra em tela cheia com a orientação travada em paisagem —
 * em pé o celular não tem largura para o traço. Redimensionar zera o canvas,
 * então o que já foi desenhado volta reescalado (ver `signature-stroke.ts`):
 * girar o aparelho no meio da assinatura não pode apagar nada.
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

/**
 * Celular em pé. Só nessa tela girar ganha espaço de verdade: num monitor, ou
 * num tablet já deitado, a dica para deitar o aparelho mentiria.
 */
const PORTRAIT_PHONE = "(orientation: portrait) and (max-width: 639px)";

/**
 * `ScreenOrientation.lock` existe no Chrome do Android e só funciona em tela
 * cheia; o Safari do iPhone não tem nenhum dos dois. As duas pontas são
 * opcionais de propósito: onde não há trava, sobra a dica de girar à mão.
 */
interface LockableOrientation {
	lock?: (orientation: "landscape") => Promise<void>;
	unlock?: () => void;
}

function lockableOrientation(): LockableOrientation | undefined {
	return (screen as Screen & { orientation?: LockableOrientation })
		.orientation;
}

async function lockLandscape() {
	try {
		await lockableOrientation()?.lock?.("landscape");
	} catch {
		// O aparelho recusou (política, gesto, navegador sem suporte).
	}
}

function unlockOrientation() {
	lockableOrientation()?.unlock?.();
}

export function SignaturePadInput({
	disabled,
	onStrokeChange,
	registerHandle,
}: SignaturePadInputProps) {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const shellRef = useRef<HTMLDivElement | null>(null);
	const padRef = useRef<SignaturePad | null>(null);
	// Tamanho em CSS pixels da última medição: é a referência para reescalar o
	// traço quando a área muda.
	const boxRef = useRef({ width: 0, height: 0 });
	const [hasStroke, setHasStroke] = useState(false);
	const [expanded, setExpanded] = useState(false);
	const portraitPhone = useMediaQuery(PORTRAIT_PHONE);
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
			const strokes = pad.isEmpty()
				? []
				: rescaleStrokes(pad.toData(), boxRef.current, {
						width,
						height,
					});
			boxRef.current = { width, height };
			canvas.width = width * ratio;
			canvas.height = height * ratio;
			const context = canvas.getContext("2d");
			if (!context) return;
			context.scale(ratio, ratio);
			pad.clear();
			// `clear` não desarma `hasStroke` aqui: o traço volta logo abaixo, e
			// o placeholder não deve piscar no meio da assinatura.
			if (strokes.length > 0) pad.fromData(strokes, { clear: false });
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

	const collapse = useCallback(() => {
		setExpanded(false);
		if (document.fullscreenElement === shellRef.current) {
			void document.exitFullscreen().catch(() => {});
		}
		unlockOrientation();
	}, []);

	// O modo ampliado prende a rolagem da página: sem isso o fundo anda atrás da
	// área de desenho. Sair da tela cheia pelo gesto do sistema (voltar, Esc) ou
	// apertar Esc desmonta o modo — manter a sobreposição sem a tela cheia
	// deixaria a pessoa presa numa área que já não ocupa a janela.
	useEffect(() => {
		if (!expanded) return;
		const onFullscreenChange = () => {
			if (!document.fullscreenElement) setExpanded(false);
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") collapse();
		};
		document.addEventListener("fullscreenchange", onFullscreenChange);
		document.addEventListener("keydown", onKeyDown);
		const { overflow } = document.body.style;
		document.body.style.overflow = "hidden";
		return () => {
			document.removeEventListener(
				"fullscreenchange",
				onFullscreenChange,
			);
			document.removeEventListener("keydown", onKeyDown);
			document.body.style.overflow = overflow;
		};
	}, [expanded, collapse]);

	function expand() {
		setExpanded(true);
		const shell = shellRef.current;
		if (!shell?.requestFullscreen) return;
		// A tela cheia é o que libera a trava de orientação. Onde ela é recusada
		// (ou nem existe), a sobreposição já ocupa a janela inteira.
		void shell.requestFullscreen().then(
			async () => {
				if (document.fullscreenElement !== shell) return;
				await lockLandscape();
			},
			() => {
				// Sem tela cheia: a área ampliada continua valendo.
			},
		);
	}

	const hint = expanded
		? portraitPhone
			? "Deite o celular para desenhar com mais espaço."
			: null
		: "Não consegue desenhar? Digite seu nome ou envie uma imagem abaixo.";

	return (
		<div
			ref={shellRef}
			className={cn(
				"flex flex-col gap-2",
				expanded && "bg-background fixed inset-0 z-50 gap-3 p-3",
			)}
		>
			<div className="flex items-center justify-between gap-2">
				<span id={labelId} className="text-sm font-medium">
					Desenhe sua assinatura
				</span>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					disabled={disabled}
					onClick={expanded ? collapse : expand}
				>
					{expanded ? <Minimize2 /> : <Maximize2 />}
					{expanded ? "Concluir" : "Ampliar"}
				</Button>
			</div>
			<div
				className={cn(
					"bg-card relative overflow-hidden rounded-md border",
					expanded && "min-h-0 flex-1",
				)}
			>
				<canvas
					ref={canvasRef}
					aria-labelledby={labelId}
					aria-describedby={hintId}
					role="img"
					// No tema escuro o traço é invertido só na tela: o canvas
					// continua com tinta escura sobre transparente, que é o PNG
					// que o certificado compõe sobre a arte. Mexer na cor do
					// traço aqui produziria uma assinatura invisível no PDF.
					className={cn(
						"touch-none dark:invert",
						expanded
							? "absolute inset-0 h-full w-full"
							: "h-40 w-full",
					)}
					style={{ touchAction: "none" }}
				/>
				{!hasStroke ? (
					<span className="text-muted-foreground pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-sm">
						Assine aqui com o dedo ou o mouse
					</span>
				) : null}
			</div>
			<div className="flex items-center justify-between gap-2">
				<p
					id={hintId}
					className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs"
				>
					{expanded && portraitPhone ? (
						<RotateCw className="size-3.5 shrink-0" />
					) : null}
					{hint}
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
