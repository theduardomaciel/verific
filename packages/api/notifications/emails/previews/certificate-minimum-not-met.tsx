import { CertificateMinimumNotMetEmail } from "../certificate-minimum-not-met";

import type { CertificateMinimumNotMetProps } from "../certificate-minimum-not-met";

const props: CertificateMinimumNotMetProps = {
	participantName: "Ana Paula de Souza",
	eventName: "Semana de Computação",
	accessUrl: "https://example.com/evento",
};

export default function Preview() {
	return <CertificateMinimumNotMetEmail {...props} />;
}
