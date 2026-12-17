import { expect, it, vi } from "vitest";
vi.mock("@/lib/action-auth", () => ({ getActionUserId: async () => null, unauthorizedAction: { success: false, data: undefined, error: "Sign in to continue." } }));
vi.mock("@/lib/services/moderation", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { getBlockedUsers, getBlockState, blockUser, unblockUser, createReport, getModerationReports, updateReportStatus, withdrawReportedListing } from "@/app/actions/moderation";
it("returns explicit session denial for every moderation and safety action", async () => {
  for (const result of [await getBlockedUsers(), await getBlockState("target"), await blockUser("target"), await unblockUser("target"), await createReport({ targetType: "USER", targetId: "target", reason: "Abuse" }), await getModerationReports(), await updateReportStatus("report", "REVIEWED"), await withdrawReportedListing("report")])
    expect(result).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
});
