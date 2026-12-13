import "@testing-library/jest-dom/vitest";

// O jsdom não implementa `matchMedia`, e `useMediaQuery` — usado pelos
// tooltips de ajuda (`InfoTip`) — depende dele. Sem isto, qualquer teste em
// jsdom que renderize um campo com tooltip cai em "matchMedia is not a
// function".
if (typeof window !== "undefined") {
	Object.defineProperty(window, "matchMedia", {
		value: (query: string) => ({
			matches: false,
			media: query,
			onchange: null,
			addEventListener: () => {},
			removeEventListener: () => {},
			addListener: () => {},
			removeListener: () => {},
			dispatchEvent: () => false,
		}),
		writable: true,
		configurable: true,
	});
}
