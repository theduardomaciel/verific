/**
 * Carga de uma atividade em minutos.
 *
 * Vale a carga declarada; sem ela, a soma das sessões. Atividade sem nenhuma
 * das duas não tem horas para certificar — é o que a tela de configuração usa
 * para explicar por que uma atividade não pode emitir documento.
 */
export function activityMinutes(activity: {
	workload: number | null;
	sessions: readonly { startsAt: Date; endsAt: Date }[];
}): number {
	if (activity.workload !== null && activity.workload > 0) {
		return Math.round(activity.workload * 60);
	}
	return activity.sessions.reduce((total, session) => {
		const ms = session.endsAt.getTime() - session.startsAt.getTime();
		return total + (ms > 0 ? Math.round(ms / 60_000) : 0);
	}, 0);
}
