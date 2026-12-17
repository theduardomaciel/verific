"use client";

import { useEffect } from "react";

import confetti from "canvas-confetti";

type ConfettiInstance = ReturnType<typeof confetti.create>;

/**
 * Um canvas por camada (z-index). O `canvas-confetti` cria o canvas na primeira
 * chamada e o reutiliza para sempre: com um só canvas, o z-index de quem
 * disparou primeiro vira o de todas as próximas — inclusive as que pedem outro.
 */
const instances = new Map<number, ConfettiInstance>();

function fireAt(zIndex: number): ConfettiInstance {
	let instance = instances.get(zIndex);
	if (!instance) {
		// Sem canvas próprio: a instância cria o dela na primeira chamada.
		instance = confetti.create(undefined, { resize: true });
		instances.set(zIndex, instance);
	}
	return instance;
}

interface UseDialogConfettiOptions {
	/** Fire the initial explosion burst. Default `true`. */
	explosion?: boolean;
	/** Initial explosion particle count */
	explosionCount?: number;
	/** Explosion spread in degrees (wider = bigger burst) */
	explosionSpread?: number;
	/** Explosion starting velocity */
	explosionStartVelocity?: number;
	/** Z-index for the explosion layer. Defaults to `zIndex` (above dialogs). */
	explosionZIndex?: number;
	/** Maintain a continuous rain while open. Default `false`. */
	rain?: boolean;
	/** Rain particle count per spawn */
	rainCount?: number;
	/** Rain gravity (lower = slower fall) */
	rainGravity?: number;
	/**
	 * Interval in ms between rain spawns. Spawning every animation frame with a
	 * long-lived particle (the old default) accumulates hundreds of live
	 * particles and drops frames on modest machines.
	 */
	rainInterval?: number;
	/** Rain particle lifetime in ticks: how far it falls before vanishing. */
	rainTicks?: number;
	/** Z-index for the rain layer. Defaults to `zIndex`. */
	rainZIndex?: number;
	/** Shared z-index default for both layers (9999: above dialogs). */
	zIndex?: number;
	/** Delay in ms before the continuous rain starts, after the initial explosion */
	rainDelay?: number;
}

/**
 * Hook to trigger confetti effects when a dialog opens.
 * - Fires an initial explosion burst (default on) on its own layer, above
 *   dialogs; pass `zIndex`/`explosionZIndex` to change it
 * - Optionally maintains a continuous rain while open (`rain: true`), starting
 *   after `rainDelay` so the explosion reads first, on its own layer
 *   (`rainZIndex` — pass a lower value to render behind the dialog background)
 * - Cleans up on close
 * - Respects prefers-reduced-motion
 */
export function useDialogConfetti(
	open: boolean,
	options: UseDialogConfettiOptions = {},
) {
	const {
		explosion = true,
		explosionCount = 150,
		explosionSpread = 80,
		explosionStartVelocity = 45,
		explosionZIndex,
		rain = false,
		rainCount = 1,
		rainGravity = 0.7,
		rainInterval = 100,
		rainTicks = 300,
		rainZIndex,
		zIndex = 9999,
		rainDelay = 0,
	} = options;

	const explosionLayer = explosionZIndex ?? zIndex;
	const rainLayer = rainZIndex ?? zIndex;

	useEffect(() => {
		if (!open) return;

		const motionOptions = { disableForReducedMotion: true };

		// Initial explosion burst. O `zIndex` precisa ir na chamada: o canvas é
		// criado com o z-index da primeira chamada da instância, e o padrão da
		// lib (100) o colocaria acima do diálogo (z-50).
		if (explosion) {
			void fireAt(explosionLayer)({
				...motionOptions,
				zIndex: explosionLayer,
				particleCount: explosionCount,
				spread: explosionSpread,
				startVelocity: explosionStartVelocity,
				origin: { x: 0.5, y: 0.6 },
			});
		}

		// Continuous rain while dialog is open. With `rainDelay` it starts only
		// after the initial explosion has played out. Um spawn a cada
		// `rainInterval` (não a cada frame): com 10 spawns/s, o canvas anima
		// dezenas de partículas por vez em vez das ~400 da versão frame a frame.
		let raf = 0;
		let rainTimeout: ReturnType<typeof setTimeout> | undefined;
		if (rain) {
			let lastSpawn = 0;
			const rainFrame = (time: number) => {
				if (time - lastSpawn >= rainInterval) {
					lastSpawn = time;
					void fireAt(rainLayer)({
						...motionOptions,
						zIndex: rainLayer,
						particleCount: rainCount,
						angle: 270,
						spread: 70,
						startVelocity: 12,
						gravity: rainGravity,
						ticks: rainTicks,
						origin: { x: Math.random(), y: -0.1 },
					});
				}
				raf = requestAnimationFrame(rainFrame);
			};
			if (rainDelay > 0) {
				rainTimeout = setTimeout(() => {
					raf = requestAnimationFrame(rainFrame);
				}, rainDelay);
			} else {
				raf = requestAnimationFrame(rainFrame);
			}
		}

		return () => {
			cancelAnimationFrame(raf);
			if (rainTimeout !== undefined) clearTimeout(rainTimeout);
			if (explosion) instances.get(explosionLayer)?.reset();
			if (rain) instances.get(rainLayer)?.reset();
		};
	}, [
		open,
		explosion,
		explosionCount,
		explosionSpread,
		explosionStartVelocity,
		explosionLayer,
		rain,
		rainCount,
		rainGravity,
		rainInterval,
		rainTicks,
		rainLayer,
		rainDelay,
	]);
}
