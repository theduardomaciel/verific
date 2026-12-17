import { Award } from "lucide-react";

import type { CertificateKind } from "@verific/drizzle/certificate-template";

/**
 * Prévia do documento emitido.
 *
 * Não é o PDF: é o desenho do documento com o que a pessoa reconhece como
 * dele — o logo do evento, o par de cores da marca e o título que o documento
 * certifica. Renderizar a primeira página do PDF de verdade exigiria rasterizar
 * um arquivo que ainda está sendo gerado (e que a pessoa baixa no botão ao
 * lado), então o espaço reservado mostra o documento na linguagem visual do
 * evento em vez das cores fixas do sistema.
 *
 * O desenho vem do arquivo do Figma (`certificate.svg`): cartão branco, título
 * com degradê da marca, linhas de texto e o selo no canto. O que muda por
 * evento é o que importa — logo, cores e título. As medidas são proporcionais
 * (`cqw` sobre o próprio cartão), então a prévia fica igual em qualquer largura
 * de diálogo, e as cores vêm resolvidas do servidor: o cartão é branco mesmo no
 * modo escuro, como o papel.
 */

/** O que cada tipo de documento certifica, como o modelo o nomeia. */
const KIND_TITLES: Record<CertificateKind, string> = {
	participant: "participação",
	monitor: "monitoria",
	speaker: "palestrante",
};

/**
 * Rabisco da assinatura, copiado do arquivo do Figma nas coordenadas da arte
 * original (303x210). É um traço à mão, não uma assinatura de verdade: marca o
 * lugar onde o documento assinado tem a assinatura.
 */
const SIGNATURE_PATH =
	"M42.168 142.704C43.3147 153.318 44.6379 163.935 45.3085 174.593C45.4666 177.106 45.7819 183.724 45.764 186.525C45.728 192.149 44.4641 185.157 44.3735 184.762C43.2936 180.055 42.3537 175.318 41.0532 170.664C39.9549 166.733 38.3947 162.755 37.9007 158.684C37.8194 158.015 37.8464 157.808 38.4761 157.97C40.5619 158.507 42.6977 158.258 44.7211 157.565C46.6557 156.903 48.3399 155.706 49.8634 154.374C49.9856 154.267 51.6135 152.286 51.5295 152.314C51.023 152.481 50.7461 153.037 50.3908 153.433C49.3937 154.544 48.9096 155.174 47.7537 156.184C45.0194 158.571 41.3313 158.915 37.8048 158.803C35.0456 158.716 32.6525 157.293 30.2772 156.041C30.2693 156.037 27.4304 153.964 28.2395 154.743C29.5146 155.97 30.4629 157.631 31.4279 159.089C33.1531 161.696 34.8818 164.343 35.9828 167.282C36.5553 168.81 36.9556 169.673 35.1198 169.711C34.6288 169.721 34.1222 169.667 33.6335 169.711C33.236 169.747 36.1765 170.891 36.4144 170.949C38.7442 171.518 41.155 171.426 43.5344 171.426C47.157 171.426 50.7561 171.508 54.3704 171.759C54.9443 171.799 56.0965 172.331 56.0965 171.759C56.0965 170.545 55.3825 168.978 55.0057 167.841C54.793 167.2 52.5921 161.553 51.9491 162.745C48.9805 168.25 45.3393 173.687 40.4179 177.689C37.8895 179.745 34.9962 181.489 32.0752 182.929C31.9444 182.993 26.5825 185.557 26.9809 184.369C27.6306 182.433 30.0102 180.617 31.392 179.297C36.1867 174.715 41.2469 170.392 46.4352 166.258C52.6782 161.283 59.1351 156.811 63.9597 150.42";

export interface CertificatePreviewBranding {
	/** Nome do evento: é o que aparece no lugar do logo quando não há um. */
	eventName: string;
	/** Logo de fundo claro — o documento é branco nos dois modos. */
	logoUrl: string | null;
	primaryColor: string;
	secondaryColor: string;
}

export interface CertificatePreviewProps extends CertificatePreviewBranding {
	kind: CertificateKind;
}

export function CertificatePreview({
	kind,
	eventName,
	logoUrl,
	primaryColor,
	secondaryColor,
}: CertificatePreviewProps) {
	// Degradê de duas cores da marca, o mesmo par que o cabeçalho do evento usa.
	const gradient = `linear-gradient(90deg, ${primaryColor}, ${secondaryColor})`;

	return (
		<div className="@container/preview relative aspect-280/180 w-full overflow-hidden rounded-lg border border-black/10 bg-white shadow-xs">
			<div className="flex h-full flex-col px-[7%] pt-[6.8cqw]">
				<div className="flex h-[9.7cqw] shrink-0 items-center justify-center">
					{logoUrl ? (
						<>
							{/* oxlint-disable-next-line next/no-img-element -- logo hospedado fora do next/image */}
							<img
								src={logoUrl}
								alt={eventName}
								className="max-h-full max-w-[60%] object-contain"
							/>
						</>
					) : (
						<span
							className="line-clamp-1 text-[5.4cqw] font-bold"
							style={{ color: primaryColor }}
						>
							{eventName}
						</span>
					)}
				</div>

				<p
					className="mt-[3.2cqw] w-full text-center text-[5.7cqw] leading-none font-semibold"
					style={{ color: primaryColor }}
				>
					Certificado de{" "}
					<span
						className="bg-clip-text text-transparent capitalize"
						style={{ backgroundImage: gradient }}
					>
						{KIND_TITLES[kind]}
					</span>
				</p>

				{/* Linhas de texto: o conteúdo muda por titular, o desenho não. */}
				<div className="mt-[5.7cqw] flex flex-col gap-[3.2cqw]">
					<span className="h-[2.9cqw] w-[48%] rounded-full bg-[#D9D9D9]" />
					<span className="h-[2.9cqw] w-[59%] rounded-full bg-[#D9D9D9]" />
					<span className="h-[2.9cqw] w-[59%] rounded-full bg-[#D9D9D9]" />
				</div>
			</div>

			<svg
				aria-hidden
				viewBox="26 148 39 40"
				className="absolute bottom-[1%] left-[5%] w-[13.5%]"
			>
				<path
					d={SIGNATURE_PATH}
					fill="none"
					stroke="#D9D9D9"
					strokeWidth={3}
					strokeLinecap="round"
				/>
			</svg>

			{/* Selo: o anel tracejado e o degradê fazem o papel de carimbo. */}
			<div
				className="absolute right-[5.7%] bottom-[10%] flex aspect-square w-[23%] rotate-[-8deg] items-center justify-center rounded-full p-[2%] shadow-sm"
				style={{
					backgroundImage: `linear-gradient(140deg, ${primaryColor}, ${secondaryColor})`,
				}}
			>
				<div className="flex size-full items-center justify-center rounded-full border border-dashed border-white/70">
					<Award
						className="size-[46%] text-white"
						strokeWidth={1.5}
					/>
				</div>
			</div>
		</div>
	);
}
