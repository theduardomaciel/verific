import {
	CertificateMinimumNotMetEmail,
	certificateMinimumNotMetPreviewProps,
} from "../certificate-minimum-not-met";

/**
 * Dev-only entry point for `react-email dev` (see `pnpm --filter @verific/api
 * email:dev`). As props vêm do template para a prévia não divergir do que o
 * registry realmente envia.
 */
export default function CertificateMinimumNotMetPreview() {
	return (
		<CertificateMinimumNotMetEmail
			{...certificateMinimumNotMetPreviewProps}
		/>
	);
}
