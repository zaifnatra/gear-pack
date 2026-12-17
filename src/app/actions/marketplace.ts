"use server";
import { getActionUserId, unauthorizedAction } from "@/lib/action-auth";
import * as service from "@/lib/services/marketplace";
import type {
  BrowseListingsInput,
  CreateListingInput,
  PrivateListingsPageInput,
} from "@/lib/services/marketplace";
export async function browseListings(input: BrowseListingsInput = {}) {
  return service.browseListings(input);
}
export async function getListing(id: string) {
  return service.getListing(id);
}
export async function createListing(
  input: CreateListingInput,
  expectedActorId?: string,
) {
  if (!expectedActorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const user = await getActionUserId(expectedActorId);
  return user ? service.createListing(user, input) : { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
}
export async function reserveListing(id: string, expectedActorId?: string) {
  if (!expectedActorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const user = await getActionUserId(expectedActorId);
  return user ? service.reserveListing(user, id) : { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
}
export async function cancelReservation(id: string, expectedActorId?: string) {
  if (!expectedActorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const user = await getActionUserId(expectedActorId);
  return user ? service.cancelReservation(user, id) : { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
}
export async function withdrawListing(id: string, expectedActorId?: string) {
  if (!expectedActorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const user = await getActionUserId(expectedActorId);
  return user ? service.withdrawListing(user, id) : { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
}
export async function markSold(
  id: string,
  confirmation?: unknown,
  expectedActorId?: string,
) {
  if (!expectedActorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const user = await getActionUserId(expectedActorId);
  return user ? service.markSold(user, id, confirmation) : { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
}
export async function openListingConversation(
  id: string,
  expectedActorId?: string,
) {
  if (!expectedActorId) return { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
  const user = await getActionUserId(expectedActorId);
  return user ? service.openListingConversation(user, id) : { ...unauthorizedAction, code: "UNAUTHENTICATED" as const };
}
export async function getMyListings(
  input: PrivateListingsPageInput = {},
  expectedActorId?: string,
) {
  if (!expectedActorId)
    return {
      ...unauthorizedAction,
      code: "UNAUTHENTICATED" as const,
      nextCursor: null,
    };
  const user = await getActionUserId(expectedActorId);
  return user
    ? service.getMyListings(user, input)
    : {
        ...unauthorizedAction,
        code: "UNAUTHENTICATED" as const,
        nextCursor: null,
      };
}
export async function getMyReservations(
  input: PrivateListingsPageInput = {},
  expectedActorId?: string,
) {
  if (!expectedActorId)
    return {
      ...unauthorizedAction,
      code: "UNAUTHENTICATED" as const,
      nextCursor: null,
    };
  const user = await getActionUserId(expectedActorId);
  return user
    ? service.getMyReservations(user, input)
    : {
        ...unauthorizedAction,
        code: "UNAUTHENTICATED" as const,
        nextCursor: null,
      };
}
export async function getMyReservation(id: string) {
  const user = await getActionUserId();
  return user ? service.getMyReservation(user, id) : unauthorizedAction;
}

export async function getSaleConfirmation(id: string) {
  const user = await getActionUserId();
  return user ? service.getSaleConfirmation(user, id) : unauthorizedAction;
}
