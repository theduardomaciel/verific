"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Keeps a callback identity stable while always invoking the latest
 * closure. Useful for memoized children that receive event handlers but
 * should not re-render just because the parent did.
 */
export function useStableCallback<Args extends unknown[], Result>(
	callback: (...args: Args) => Result,
): (...args: Args) => Result {
	const ref = useRef(callback);

	useEffect(() => {
		ref.current = callback;
	});

	return useCallback((...args: Args) => ref.current(...args), []);
}
