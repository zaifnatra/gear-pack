import {
  browseListings,
  createListing,
  CreateListingSchema,
  BrowseListingsSchema,
} from "@/lib/services/marketplace";
import { getApiUser } from "@/lib/supabase/api";
import {
  parseBody,
  respond,
  unauthorized,
  badRequest,
} from "@/lib/api/respond";
export async function GET(request: Request) {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const input = {
    ...query,
    ...Object.fromEntries(
      ["limit", "minPriceCents", "maxPriceCents"]
        .filter((k) => query[k] !== undefined)
        .map((k) => [k, Number(query[k])]),
    ),
  };
  const parsed = BrowseListingsSchema.safeParse(input);
  return parsed.success
    ? respond(await browseListings(parsed.data))
    : badRequest(parsed.error.issues[0].message);
}
export async function POST(request: Request) {
  const auth = await getApiUser(request);
  if (!auth) return unauthorized();
  if ('response' in auth) return auth.response;
  const parsed = await parseBody(request, CreateListingSchema);
  if (parsed.response) return parsed.response;
  return respond(await createListing(auth.user.id, parsed.data));
}
