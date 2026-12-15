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
};

/** Planning facts only: listed weights are not a complete trail-load or safety assessment. */
export function checkCrewPacking(members: CrewMember[], gear: CrewGear[]) {
  const crewIds = new Set(members.map((member) => member.id));
  const hasWeight = (item: CrewGear) =>
    item.weightGrams !== null &&
    Number.isFinite(item.weightGrams) &&
    item.weightGrams >= 0;
  const unassigned = gear.filter(
    (item) => !item.carriedById || !crewIds.has(item.carriedById),
  );
  const providersToConfirm = gear.filter(
    (item) => item.isShared && item.ownerId && !crewIds.has(item.ownerId),
  );
  const unknownWeights = gear.filter((item) => !hasWeight(item));
  const unpacked = gear.filter((item) => !item.isPacked);
  const loads = members.map((member) => {
    const assigned = gear.filter((item) => item.carriedById === member.id);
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
    };
  });
  return {
    loads,
    unassigned,
    providersToConfirm,
    unknownWeights,
    unpacked,
    packedEntries: gear.length - unpacked.length,
    totalEntries: gear.length,
  };
}
