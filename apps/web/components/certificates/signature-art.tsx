import { cn } from "@/lib/utils";

/**
 * Arte de uma assinatura no tema atual.
 *
 * O PNG da assinatura é traço escuro — é o que o certificado compõe sobre a
 * arte, sem caixa branca em volta. Para julgar o traço no tema escuro a imagem é
 * invertida (`dark:invert`), mas o fundo não pode ir junto: o branco viraria
 * preto. A chapa fica no invólucro (branca no claro, `bg-card` no escuro) e a
 * mistura cuida do que veio no arquivo:
 *
 * - `multiply` no claro: fundo branco do arquivo some contra a chapa;
 * - `screen` no escuro, sobre o invertido: fundo branco vira preto e some,
 *   deixando só o traço claro.
 *
 * `isolate` limita a mistura ao próprio thumbnail, senão ela alcança o card e a
 * página. Nada disso toca o arquivo guardado nem o PDF.
 *
 * Não serve para a prévia do documento no editor: ali a assinatura aparece como
 * vai ser impressa, e quem decide inverter é o controle "Inverter" do bloco.
 */
export function SignatureArt({
	src,
	alt,
	className,
}: {
	src: string;
	alt: string;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"isolate flex items-center justify-center overflow-hidden bg-white dark:bg-card",
				className,
			)}
		>
			{/* oxlint-disable-next-line next/no-img-element -- assinatura hospedada fora do next/image */}
			<img
				src={src}
				alt={alt}
				className="h-full w-full object-contain mix-blend-multiply dark:mix-blend-screen dark:invert"
			/>
		</span>
	);
}
