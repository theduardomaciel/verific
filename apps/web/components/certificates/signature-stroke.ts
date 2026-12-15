/**
 * Traço do pad de assinatura.
 *
 * `signature_pad` guarda os pontos em CSS pixels do canvas. A área de desenho
 * muda de tamanho no meio da assinatura — girar o celular, abrir o modo
 * ampliado, a barra do navegador aparecer — e o backing store do canvas é
 * recriado nessa hora, o que apaga tudo. Os pontos guardados precisam voltar
 * reescalados para a área nova, senão o que a pessoa já desenhou some.
 */

export interface PadBox {
	width: number;
	height: number;
}

export interface PadPoint {
	x: number;
	y: number;
	pressure: number;
	time: number;
}

/**
 * Reescala os pontos de `from` para `to`, proporcionalmente em cada eixo.
 *
 * Devolve os mesmos grupos (sem copiar) quando não há o que reescalar: o
 * primeiro resize chega com `from` zerado, e medir a área de novo no mesmo
 * tamanho não muda o traço. A espessura fica como está — é o mesmo desenho,
 * em outra proporção.
 */
export function rescaleStrokes<Group extends { points: PadPoint[] }>(
	groups: Group[],
	from: PadBox,
	to: PadBox,
): Group[] {
	if (from.width <= 0 || from.height <= 0) return groups;
	if (from.width === to.width && from.height === to.height) return groups;
	const scaleX = to.width / from.width;
	const scaleY = to.height / from.height;
	return groups.map((group) => ({
		...group,
		points: group.points.map((point) => ({
			...point,
			x: point.x * scaleX,
			y: point.y * scaleY,
		})),
	}));
}
