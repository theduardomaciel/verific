// Injected into every recorded page: smooth custom cursor, click ripples, a
// quick scale pulse on the cursor when it clicks, and the Next.js dev indicator
// hidden. Attached after the parser has created <head> and <body> — nodes added
// earlier are dropped when the parsed document replaces the initial one.
// Re-attached if a re-render swaps them.
(() => {
	const CSS =
		"*, *::before, *::after { cursor: none !important; }" +
		"nextjs-portal, #next-logo, [data-nextjs-toast] { display: none !important; }";

	function boot() {
		if (!document.body || !document.head) {
			requestAnimationFrame(boot);
			return;
		}

		const style = document.createElement("style");
		style.id = "demo-style";
		style.textContent = CSS;
		document.head.appendChild(style);

		const cursor = document.createElement("div");
		cursor.id = "demo-cursor";
		cursor.style.cssText =
			"position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform;transform-origin:5px 3px;";
		cursor.innerHTML =
			'<svg width="26" height="26" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.45))"><path d="M5 3l14 7.2-6.2 1.6L9.6 18 5 3z" fill="#111827" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
		document.body.appendChild(cursor);

		let tx = innerWidth / 2;
		let ty = innerHeight / 2;
		let x = tx;
		let y = ty;
		// instante do último clique: o cursor dá um pulso de escala curto, em
		// volta da ponta da seta, para o clique ficar visível mesmo sem o anel
		let pulse = -1e9;
		const PULSE_MS = 240;
		addEventListener(
			"mousemove",
			(e) => {
				tx = e.clientX;
				ty = e.clientY;
			},
			{ passive: true },
		);
		(function loop() {
			x += (tx - x) * 0.3;
			y += (ty - y) * 0.3;
			const t = (performance.now() - pulse) / PULSE_MS;
			const scale = t < 1 ? 1 + 0.18 * Math.sin(Math.PI * t) : 1;
			cursor.style.transform = `translate(${x - 4}px,${y - 2}px) scale(${scale})`;
			requestAnimationFrame(loop);
		})();

		addEventListener(
			"mousedown",
			(e) => {
				pulse = performance.now();
				const ring = document.createElement("div");
				ring.style.cssText = `position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #2563eb;border-radius:9999px;width:14px;height:14px;left:${e.clientX}px;top:${e.clientY}px;transform:translate(-50%,-50%) scale(.4);opacity:.95;transition:transform .45s ease-out,opacity .45s ease-out;`;
				document.body.appendChild(ring);
				requestAnimationFrame(() => {
					ring.style.transform = "translate(-50%,-50%) scale(3.4)";
					ring.style.opacity = "0";
				});
				setTimeout(() => ring.remove(), 520);
			},
			{ passive: true },
		);

		setInterval(() => {
			if (!document.getElementById("demo-cursor"))
				document.body.appendChild(cursor);
			if (!document.getElementById("demo-style"))
				document.head.appendChild(style);
		}, 400);
	}

	boot();
})();
