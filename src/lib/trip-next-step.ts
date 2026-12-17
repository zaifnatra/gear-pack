import { checkCrewPacking, type CrewGear, type CrewMember } from "./crew-check";
export const TRIP_GEAR_FOCUS_EVENT = "gearpack:focus-trip-gear";

type NextStep = { title: string; detail: string; action: string; itemId?: string; view?: "shared" | "mine" };
type Input = {
  members: CrewMember[];
  gear: CrewGear[];
  currentUserId: string;
  organizerId?: string;
  tripEnded?: boolean;
};

/** Suggest a review, never imply consent, possession, or trail readiness. */
export function getTripNextStep({ members, gear, currentUserId, organizerId, tripEnded = false }: Input): NextStep {
  const active = gear.filter(item => !item.returnedAt);
  const joined = new Set(members.map(member => member.id));
  const name = (id: string | null | undefined) => members.find(member => member.id === id)?.name || "the owner";
  const step = (item: CrewGear, title: string, detail: string, action = "Open packing list"): NextStep => ({
    title, detail, action,
    ...(item.isShared || item.ownerId === currentUserId || item.carriedById === currentUserId
      ? { itemId: item.id, view: item.isShared ? "shared" as const : "mine" as const } : {}),
  });
  const reviewable = (item: CrewGear) => item.ownerId === currentUserId || item.carriedById === currentUserId || (item.isShared && organizerId === currentUserId);
  const agreed = (item: CrewGear) => item.ownerApproval === "ACCEPTED" && item.carrierAcceptance === "ACCEPTED";
  const borrowed = (item: CrewGear) => !!item.ownerId && !!item.carriedById && item.ownerId !== item.carriedById;
  const requested = active.find(item => item.handedOverAt && item.returnRequestedAt && item.ownerId === currentUserId);
  if (requested) return step(requested, "Confirm a return", `Confirm ${requested.name} is back with you.`);
  const toReturn = tripEnded && active.find(item => item.handedOverAt && !item.returnRequestedAt && borrowed(item) && item.carriedById === currentUserId);
  if (toReturn) return step(toReturn, "Return borrowed gear", `Let ${name(toReturn.ownerId)} know ${toReturn.name} is ready to return.`);
  const returning = active.find(item => item.handedOverAt && item.returnRequestedAt);
  if (returning) return step(returning, "Waiting for a return confirmation", `${name(returning.ownerId)} needs to confirm ${returning.name} is back.`);
  const outstanding = tripEnded && active.find(item => item.handedOverAt && borrowed(item));
  if (outstanding) return step(outstanding, "Arrange gear returns", `Pickup of ${outstanding.name} is recorded for ${name(outstanding.carriedById)}. The carrier can mark it ready to return.`);
  if (tripEnded) return { title: "Review your trip kit", detail: "No recorded loans are awaiting return. Review the list before planning another trip.", action: "Review packing list" };
  if (!gear.length) return {
    title: "Build your crew’s kit",
    detail: "Choose shared gear from your friends’ closets, then add your own.",
    action: "Choose gear",
  };
  if (!active.length) return { title: "Borrowed gear returned", detail: "Every listed entry has been returned to its owner.", action: "Review packing list" };

  const unassigned = active.find(item => !item.handedOverAt && (!item.carriedById || !joined.has(item.carriedById)) && reviewable(item));
  if (unassigned) return step(unassigned, "Choose a carrier", `Assign ${unassigned.name} to someone who has joined.`);
  const ownerDecision = active.find(item => !item.handedOverAt && item.ownerId === currentUserId &&
    (item.ownerApproval !== "ACCEPTED" || (item.carriedById === item.ownerId && !agreed(item))));
  if (ownerDecision) return step(ownerDecision, "Review your gear assignment", `Confirm or decline the plan for ${ownerDecision.name}.`);
  const carrierDecision = active.find(item => !item.handedOverAt && item.carriedById === currentUserId && item.ownerId !== currentUserId && item.carrierAcceptance !== "ACCEPTED");
  if (carrierDecision) return step(carrierDecision, "Confirm what you’ll carry", `Review ${carrierDecision.name} from ${name(carrierDecision.ownerId)}’s closet.`);
  const pickup = active.find(item => !item.handedOverAt && borrowed(item) && agreed(item) && item.ownerId === currentUserId && joined.has(item.carriedById!));
  if (pickup) return step(pickup, "Confirm a pickup", `Confirm after handing ${pickup.name} to ${name(pickup.carriedById)}.`);
  const packable = active.find(item => !item.isPacked && !item.returnRequestedAt && agreed(item) &&
    !!item.carriedById && joined.has(item.carriedById) && (!borrowed(item) || !!item.handedOverAt) && reviewable(item));
  if (packable) return step(packable, "Pack your listed gear", `Mark ${packable.name} packed once it is in the pack.`);

  const check = checkCrewPacking(members, active);
  if (check.unassigned.length) return { title: "Waiting for carrier assignments", detail: `${check.unassigned.length} listed ${check.unassigned.length === 1 ? "entry needs" : "entries need"} a joined carrier. The owner or organizer can assign them.`, action: "Review packing list" };
  if (check.pendingCommitments.length) return { title: "Waiting for gear confirmations", detail: `${check.pendingCommitments.length} listed ${check.pendingCommitments.length === 1 ? "entry still needs" : "entries still need"} an owner or carrier decision.`, action: "Review packing list" };
  if (check.pickupsToConfirm.length) return { title: "Waiting for pickup confirmations", detail: "Owners confirm pickup after handing borrowed gear to its carrier.", action: "Review packing list" };
  if (check.unpacked.length) return { title: "The crew is packing", detail: `${check.unpacked.length} listed ${check.unpacked.length === 1 ? "entry is" : "entries are"} still unpacked.`, action: "Review packing list" };
  return { title: "Listed gear is packed", detail: "Your crew has marked the active packing list complete. Check the route and conditions before leaving.", action: "Review packing list" };
}
