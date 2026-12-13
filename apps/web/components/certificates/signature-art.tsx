import { cn } from "@/lib/utils";

/**
 * Arte de uma assinatura no tema atual.
 *
 * O PNG da assinatura é traço escuro sobre transparente — é o que o certificado
 * compõe sobre a arte, sem caixa branca em volta. Sobre fundo transparente o
 * traço sumiria no tema escuro, então a imagem ganha o papel branco por baixo; e
 * no escuro o par inteiro inverte (`dark:invert`), traço claro sobre chapa
 * escura. É só exibição: o arquivo guardado não muda, e o PDF continua preto no
 * branco.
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
		// oxlint-disable-next-line next/no-img-element -- assinatura hospedada fora do next/image
		<img
			src={src}
			alt={alt}
			className={cn("bg-white object-contain dark:invert", className)}
		/>
	);
}
