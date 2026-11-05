import { describe, expect, it } from "vitest";

import { attendedActivityIds, hasAttendedActivity } from "./attendance";

const records = [
	{ activityId: "a1" },
	{ activityId: "a1" },
	{ activityId: "a2" },
];

describe("attendance", () => {
	it("deduplica atividades com presença", () => {
		expect([...attendedActivityIds(records)]).toEqual(["a1", "a2"]);
	});

	it("reconhece presença em uma atividade", () => {
		expect(hasAttendedActivity(records, "a1")).toBe(true);
		expect(hasAttendedActivity(records, "missing")).toBe(false);
	});

	it("sem registros não há presença", () => {
		expect(hasAttendedActivity([], "a1")).toBe(false);
	});
});
