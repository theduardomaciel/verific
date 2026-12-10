import { beforeEach, describe, expect, it, vi } from "vitest";

const { revokeActivityPoints } = vi.hoisted(() => ({
	revokeActivityPoints: vi.fn(),
}));

vi.mock("./gamification", () => ({ revokeActivityPoints }));

import { clearParticipantAttendance } from "./monitor-conversion";

import type { Tx } from "../seats";

const PROJECT = "e1";
const ACTIVITY = "a1";

function txWith(options: {
	sessions: string[];
	deleted?: number;
	savepoint?: () => Promise<void>;
}) {
	const deleteWhere = vi.fn(() => ({
		returning: async () =>
			Array.from({ length: options.deleted ?? 0 }, () => ({
				participantId: "p1",
			})),
	}));
	const deleteMock = vi.fn(() => ({ where: deleteWhere }));
	const selectMock = vi.fn(() => selectChain);
	const selectChain = Object.assign(
		Promise.resolve(options.sessions.map((id) => ({ id }))),
		{
			from: () => selectChain,
			where: () => selectChain,
		},
	);
	return {
		tx: {
			select: selectMock,
			delete: deleteMock,
			transaction:
				options.savepoint ??
				(async (fn: (sp: unknown) => Promise<unknown>) =>
					fn(undefined)),
		} as unknown as Tx,
		deleteMock,
		selectMock,
	};
}

describe("clearParticipantAttendance", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		revokeActivityPoints.mockResolvedValue(0);
	});

	it("apaga as presenças da atividade e revoga os pontos", async () => {
		const { tx, deleteMock } = txWith({
			sessions: ["s1", "s2"],
			deleted: 2,
		});

		const result = await clearParticipantAttendance(tx, {
			projectId: PROJECT,
			activityId: ACTIVITY,
			participantIds: ["p1", "p2"],
		});

		expect(deleteMock).toHaveBeenCalledTimes(1);
		expect(result).toEqual({ deleted: 2, revoked: 2 });
		expect(revokeActivityPoints).toHaveBeenCalledTimes(2);
		expect(revokeActivityPoints).toHaveBeenCalledWith(undefined, {
			projectId: PROJECT,
			participantId: "p1",
			activityId: ACTIVITY,
			sessionIds: ["s1", "s2"],
		});
	});

	it("sem sessões na atividade não apaga nem revoga", async () => {
		const { tx, deleteMock } = txWith({ sessions: [] });

		const result = await clearParticipantAttendance(tx, {
			projectId: PROJECT,
			activityId: ACTIVITY,
			participantIds: ["p1"],
		});

		expect(deleteMock).not.toHaveBeenCalled();
		expect(revokeActivityPoints).not.toHaveBeenCalled();
		expect(result).toEqual({ deleted: 0, revoked: 0 });
	});

	it("sem participantes não toca no banco", async () => {
		const { tx, selectMock } = txWith({ sessions: ["s1"] });

		const result = await clearParticipantAttendance(tx, {
			projectId: PROJECT,
			activityId: ACTIVITY,
			participantIds: [],
		});

		expect(selectMock).not.toHaveBeenCalled();
		expect(result).toEqual({ deleted: 0, revoked: 0 });
	});

	it("falha na gamificação não impede a limpeza", async () => {
		const { tx } = txWith({
			sessions: ["s1"],
			deleted: 1,
			savepoint: async () => {
				throw new Error("ranking fora do ar");
			},
		});

		const result = await clearParticipantAttendance(tx, {
			projectId: PROJECT,
			activityId: ACTIVITY,
			participantIds: ["p1"],
		});

		expect(result).toEqual({ deleted: 1, revoked: 0 });
	});
});
