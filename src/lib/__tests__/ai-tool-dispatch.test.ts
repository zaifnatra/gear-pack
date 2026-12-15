import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/ai/tools", () => ({
  createTrip: vi.fn(),
  getUserGear: vi.fn(),
  getUserProfile: vi.fn(),
  getWeatherForecast: vi.fn(),
  updateUserPreferences: vi.fn(),
  addGearToTrip: vi.fn().mockResolvedValue({ success: false }),
}));
vi.mock("@/lib/backboard", () => ({
  submitToolOutputs: vi.fn().mockResolvedValue({ status: "completed" }),
}));
import { pollRun } from "@/lib/ai/chat/polling";
import { addGearToTrip } from "@/lib/ai/tools";
beforeEach(() => vi.clearAllMocks());
it("binds model-generated gear mutations to the authenticated caller", async () => {
  const args = {
    userId: "forged-owner",
    tripId: "trip",
    gearItems: [{ gearId: "gear" }],
  };
  await pollRun(
    "thread",
    {
      run_id: "run",
      status: "requires_action",
      tool_calls: [
        {
          id: "tool",
          function: {
            name: "add_gear_to_trip",
            arguments: JSON.stringify(args),
          },
        },
      ],
    },
    "actual-caller",
  );
  expect(addGearToTrip).toHaveBeenCalledWith("actual-caller", args);
});
