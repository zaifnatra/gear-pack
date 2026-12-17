import type * as social from "@/lib/services/social";
import type * as messages from "@/lib/services/messages";
import type * as gear from "@/lib/services/gear";
import type * as trips from "@/lib/services/trips";
import type * as tripGear from "@/lib/services/tripGear";

export type Friend = NonNullable<
  Awaited<ReturnType<typeof social.getFriends>>["data"]
>[number];
export type FriendRequest = Pick<
  NonNullable<
    Awaited<ReturnType<typeof social.getPendingRequests>>["data"]
  >[number],
  "id" | "user"
>;
export type SentRequest = NonNullable<
  Awaited<ReturnType<typeof social.getSentRequests>>["data"]
>[number];
export type UserSearchResult = NonNullable<
  Awaited<ReturnType<typeof social.searchUsers>>["data"]
>[number];
export type GearWithCategory = NonNullable<
  Awaited<ReturnType<typeof gear.getGearItems>>["data"]
>[number];
export type TripDetails = NonNullable<
  NonNullable<Awaited<ReturnType<typeof trips.getTrip>>>["trip"]
>;
export type TripGearDetails = NonNullable<
  Awaited<ReturnType<typeof tripGear.getTripGear>>["data"]
>[number];
type ConversationWithMessages = NonNullable<
  Awaited<ReturnType<typeof messages.getConversationPage>>["data"]
>[number];
export type ChatConversation = Omit<ConversationWithMessages, "messages"> & {
  messages?: ConversationWithMessages["messages"];
};
