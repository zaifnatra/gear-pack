import { expect, it } from "vitest";
import { checkCrewPacking, type CrewGear } from "@/lib/crew-check";
const members = [
  { id: "alex", name: "Alex" },
  { id: "sam", name: "Sam" },
];
const item: CrewGear = {
  id: "tent",
  name: "Tent",
  weightGrams: 1800,
  quantity: 1,
  carriedById: "alex",
  isShared: true,
  isPacked: false,
};
it("calculates per-carrier weights using quantity", () => {
  const result = checkCrewPacking(members, [{ ...item, quantity: 2 }]);
  expect(result.loads[0]).toMatchObject({
    knownWeightGrams: 3600,
    sharedEntries: 1,
    entries: 1,
  });
  expect(result.loads[1]).toMatchObject({ knownWeightGrams: 0, entries: 0 });
});
it("does not disguise unknown or invalid weights as complete zero-weight totals", () => {
  for (const weightGrams of [null, NaN, Infinity, -1]) {
    const result = checkCrewPacking(members, [{ ...item, weightGrams }]);
    expect(result.unknownWeights).toHaveLength(1);
    expect(result.loads[0]).toMatchObject({
      knownWeightGrams: 0,
      unknownWeights: 1,
    });
  }
  expect(
    checkCrewPacking(members, [{ ...item, weightGrams: 0 }]).unknownWeights,
  ).toHaveLength(0);
});
it("requires a new assignment when a carrier has left the accepted crew", () => {
  const result = checkCrewPacking([members[1]], [item]);
  expect(result.unassigned).toEqual([item]);
  expect(result.loads[0].knownWeightGrams).toBe(0);
});
it("counts packing confirmations per entry rather than inventing unit-level confirmations", () => {
  const result = checkCrewPacking(members, [
    { ...item, quantity: 3, isPacked: true },
    { ...item, id: "stove", carriedById: null },
  ]);
  expect(result.packedEntries).toBe(1);
  expect(result.totalEntries).toBe(2);
  expect(result.unpacked).toHaveLength(1);
  expect(result.unassigned).toHaveLength(1);
});
it("handles an empty trip without fabricating readiness", () => {
  expect(checkCrewPacking(members, [])).toMatchObject({
    totalEntries: 0,
    packedEntries: 0,
    unpacked: [],
    unknownWeights: [],
  });
});
it("flags a shared provider who is no longer joining even if the carrier is still assigned", () => {
  const result = checkCrewPacking(members, [
    { ...item, ownerId: "former-member", carriedById: "alex", isPacked: true },
  ]);
  expect(result.unassigned).toHaveLength(0);
  expect(result.providersToConfirm).toHaveLength(1);
  expect(result.packedEntries).toBe(1);
});
it("does not invent provider problems when ownership is unknown or gear is personal", () => {
  expect(
    checkCrewPacking(members, [
      item,
      { ...item, id: "personal", ownerId: "former-member", isShared: false },
    ]).providersToConfirm,
  ).toHaveLength(0);
});
it("distinguishes listed weight from confirmed weight and actual pickup", () => {
  const pending = { ...item, ownerId: "sam", carriedById: "alex", ownerApproval: "PENDING" as const, carrierAcceptance: "ACCEPTED" as const, quantity: 2 };
  const proposed = checkCrewPacking(members, [pending]);
  expect(proposed.ownerConfirmations).toHaveLength(1);
  expect(proposed.loads[0]).toMatchObject({ knownWeightGrams: 3600, confirmedWeightGrams: 0, pendingEntries: 1 });
  const agreed = { ...pending, ownerApproval: "ACCEPTED" as const };
  expect(checkCrewPacking(members, [agreed]).pickupsToConfirm).toHaveLength(1);
  const pickedUp = checkCrewPacking(members, [{ ...agreed, handedOverAt: new Date() }]);
  expect(pickedUp.pickupsToConfirm).toHaveLength(0);
  expect(pickedUp.loads[0]).toMatchObject({ knownWeightGrams: 3600, confirmedWeightGrams: 3600, pendingEntries: 0 });
});
it("does not count returned gear in a person's carried load or packing progress", () => {
  const returned = { ...item, weightGrams: null, ownerId: "sam", ownerApproval: "ACCEPTED" as const, carrierAcceptance: "ACCEPTED" as const, handedOverAt: new Date(), returnRequestedAt: new Date(), returnedAt: new Date(), isPacked: true };
  const result = checkCrewPacking(members, [returned]);
  expect(result.returned).toHaveLength(1);
  expect(result.loads[0]).toMatchObject({ entries: 0, knownWeightGrams: 0, confirmedWeightGrams: 0 });
  expect(result.packedEntries).toBe(0);
  expect(result.returnsRequested).toHaveLength(0);
  expect(result.unknownWeights).toHaveLength(0);
});
