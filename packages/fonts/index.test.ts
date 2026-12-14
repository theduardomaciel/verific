import { describe, expect, it } from "vitest";

import * as root from "./index";

describe("root entry (páginas públicas só importam daqui)", () => {
	it("não puxa o catálogo (getFont/getCatalog ficam nos submódulos)", () => {
		expect("getFont" in root).toBe(false);
		expect("getCatalog" in root).toBe(false);
	});
});
