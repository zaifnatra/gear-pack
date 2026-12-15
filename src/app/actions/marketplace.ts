"use server";
import { getActionUserId, unauthorizedAction } from "@/lib/action-auth";
import * as service from "@/lib/services/marketplace";
import type {
  BrowseListingsInput,
  CreateListingInput,
} from "@/lib/services/marketplace";
export async function browseListings(input: BrowseListingsInput = {}) {
  return service.browseListings(input);
}
export async function getListing(id: string) {
  return service.getListing(id);
}
export async function createListing(input: CreateListingInput) {
  const user = await getActionUserId();
  return user ? service.createListing(user, input) : unauthorizedAction;
}
export async function reserveListing(id: string) {
  const user = await getActionUserId();
  return user ? service.reserveListing(user, id) : unauthorizedAction;
}
export async function cancelReservation(id: string) {
  const user = await getActionUserId();
  return user ? service.cancelReservation(user, id) : unauthorizedAction;
}
export async function withdrawListing(id: string) {
  const user = await getActionUserId();
  return user ? service.withdrawListing(user, id) : unauthorizedAction;
}
export async function markSold(id: string) {
  const user = await getActionUserId();
  return user ? service.markSold(user, id) : unauthorizedAction;
}
export async function openListingConversation(id: string) {
  const user = await getActionUserId();
  return user ? service.openListingConversation(user, id) : unauthorizedAction;
}
export async function getMyListings() {
  const user = await getActionUserId();
  return user ? service.getMyListings(user) : unauthorizedAction;
}
export async function getMyReservations() {
  const user = await getActionUserId();
  return user ? service.getMyReservations(user) : unauthorizedAction;
}
export async function getMyReservation(id: string) {
  const user = await getActionUserId();
  return user ? service.getMyReservation(user, id) : unauthorizedAction;
}
