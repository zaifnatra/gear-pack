export type CrewMember = { id: string; name: string };
export type CrewGear = {
  id: string;
  name: string;
  weightGrams: number | null;
  quantity: number;
  carriedById: string | null;
  isShared: boolean;
  isPacked: boolean;
  ownerId?: string;
  ownerApproval?: "PENDING" | "ACCEPTED" | "DECLINED";
  carrierAcceptance?: "PENDING" | "ACCEPTED" | "DECLINED";
  handedOverAt?: Date | string | null;
  returnRequestedAt?: Date | string | null;
  returnedAt?: Date | string | null;
};

/** Planning facts only: listed weights are not a complete trail-load or safety assessment. */
export function checkCrewPacking(members: CrewMember[], gear: CrewGear[]) {
  const crewIds = new Set(members.map((member) => member.id));
  const hasWeight = (item: CrewGear) =>
    item.weightGrams !== null &&
    Number.isFinite(item.weightGrams) &&
    item.weightGrams >= 0;
  const unassigned = gear.filter(
    (item) => !item.returnedAt && (!item.carriedById || !crewIds.has(item.carriedById)),
  );
  const providersToConfirm = gear.filter(
    (item) => !item.returnedAt && item.isShared && item.ownerId && !crewIds.has(item.ownerId) && item.ownerApproval !== "ACCEPTED",
  );
  const ownerConfirmations = gear.filter(item => !item.returnedAt && item.ownerApproval !== undefined && item.ownerApproval !== "ACCEPTED");
  const carrierConfirmations = gear.filter(item => !item.returnedAt && item.carrierAcceptance !== undefined && item.carrierAcceptance !== "ACCEPTED");
  const pickupsToConfirm = gear.filter(item => !item.returnedAt && item.ownerId && item.carriedById && item.ownerId !== item.carriedById && item.ownerApproval === "ACCEPTED" && item.carrierAcceptance === "ACCEPTED" && !item.handedOverAt);
  const returnsRequested = gear.filter(item => !!item.returnRequestedAt && !item.returnedAt);
  const returned = gear.filter(item => !!item.returnedAt);
  const pendingCommitments = gear.filter(item => ownerConfirmations.includes(item) || carrierConfirmations.includes(item));
  const confirmed = (item: CrewGear) => !item.returnedAt && !item.returnRequestedAt && !pendingCommitments.includes(item) && !pickupsToConfirm.includes(item);
  const unknownWeights = gear.filter((item) => !item.returnedAt && !hasWeight(item));
  const unpacked = gear.filter((item) => !item.returnedAt && !item.isPacked);
  const loads = members.map((member) => {
    const assigned = gear.filter((item) => !item.returnedAt && item.carriedById === member.id);
    return {
      ...member,
      entries: assigned.length,
      packedEntries: assigned.filter((item) => item.isPacked).length,
      knownWeightGrams: assigned.reduce(
        (sum, item) =>
          sum + (hasWeight(item) ? item.weightGrams! * item.quantity : 0),
        0,
      ),
      unknownWeights: assigned.filter((item) => !hasWeight(item)).length,
      sharedEntries: assigned.filter((item) => item.isShared).length,
      pendingEntries: assigned.filter(item => !confirmed(item)).length,
      confirmedWeightGrams: assigned.filter(confirmed).reduce((sum, item) => sum + (hasWeight(item) ? item.weightGrams! * item.quantity : 0), 0),
    };
  });
  return {
    loads,
    unassigned,
    providersToConfirm,
    ownerConfirmations,
    carrierConfirmations,
    pickupsToConfirm,
    pendingCommitments,
    returnsRequested,
    returned,
    unknownWeights,
    unpacked,
    packedEntries: gear.filter(item => !item.returnedAt && item.isPacked).length,
    totalEntries: gear.length,
  };
}
