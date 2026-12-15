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

// `@radix-ui/react-use-size` — usado pela caixa de seleção — mede o elemento
// com `ResizeObserver`, que o jsdom não implementa. Um observador vazio basta:
// nenhum teste depende da medida.
if (typeof window !== "undefined" && !("ResizeObserver" in window)) {
	Object.defineProperty(window, "ResizeObserver", {
		value: class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
		writable: true,
		configurable: true,
	});
}
