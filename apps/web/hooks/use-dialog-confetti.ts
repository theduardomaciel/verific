"use client";

import { useEffect } from "react";

import confetti from "canvas-confetti";

interface UseDialogConfettiOptions {
	/** Fire the initial explosion burst. Default `true`. */
	explosion?: boolean;
	/** Initial explosion particle count */
	explosionCount?: number;
	/** Maintain a continuous rain while open. Default `false`. */
	rain?: boolean;
	/** Rain particle count per frame */
	rainCount?: number;
	/** Rain gravity (lower = slower fall) */
	rainGravity?: number;
	/** Z-index for confetti canvas — above the dialog by default */
	zIndex?: number;
	/** Delay in ms before the continuous rain starts, after the initial explosion */
	rainDelay?: number;
}

/**
 * Hook to trigger confetti effects when a dialog opens.
 * - Fires an initial explosion burst (default on), above the dialog by default
 *   (`zIndex` 9999; pass a lower value to render behind the dialog background)
 * - Optionally maintains a continuous rain while open (`rain: true`), starting
 *   after `rainDelay` so the explosion reads first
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
		rain = false,
		rainCount = 1,
		rainGravity = 0.7,
		zIndex = 9999,
		rainDelay = 0,
	} = options;

	useEffect(() => {
		if (!open) return;

		const baseOptions = {
			disableForReducedMotion: true,
			zIndex,
		};

		// Initial explosion burst
		if (explosion) {
			void confetti({
				...baseOptions,
				particleCount: explosionCount,
				spread: 80,
				startVelocity: 45,
				origin: { x: 0.5, y: 0.6 },
			});
		}

		// Continuous rain while dialog is open. With `rainDelay` it starts only
		// after the initial explosion has played out.
		let raf = 0;
		let rainTimeout: ReturnType<typeof setTimeout> | undefined;
		if (rain) {
			const rainFrame = () => {
				void confetti({
					...baseOptions,
					particleCount: rainCount,
					angle: 270,
					spread: 70,
					startVelocity: 12,
					gravity: rainGravity,
					ticks: 400,
					origin: { x: Math.random(), y: -0.1 },
				});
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
			confetti.reset();
		};
	}, [
		open,
		explosion,
		explosionCount,
		rain,
		rainCount,
		rainGravity,
		zIndex,
		rainDelay,
	]);
}
