import {
  getMyReservations,
  PrivateListingsPageSchema,
} from "@/lib/services/marketplace";
import { getApiUser } from "@/lib/supabase/api";
import { respond, unauthorized, badRequest } from "@/lib/api/respond";
export async function GET(request: Request) {
  const auth = await getApiUser(request);
  if (!auth) return unauthorized();
  if ('response' in auth) return auth.response;
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = PrivateListingsPageSchema.safeParse({
    ...query,
    ...(query.limit !== undefined ? { limit: Number(query.limit) } : {}),
  });
  return parsed.success
    ? respond(await getMyReservations(auth.user.id, parsed.data))
    : badRequest(parsed.error.issues[0].message);
}
