import { CertificateAvailableEmail } from "../certificate-available";

import type { CertificateAvailableProps } from "../certificate-available";

const props: CertificateAvailableProps = {
	participantName: "Ana Paula de Souza",
	eventName: "Semana de Computação",
	accessUrl: "https://example.com/account/certificates",
	certificates: [
		{
			label: "Participação",
			workloadText: "40 horas",
			code: "ABCD-EFGH-JKLM",
		},
	],
};

export default function Preview() {
	return <CertificateAvailableEmail {...props} />;
}
