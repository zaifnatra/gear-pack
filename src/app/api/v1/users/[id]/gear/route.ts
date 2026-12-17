import { getFriendClosetPage } from "@/lib/services/friendCloset";
import { getApiUser } from "@/lib/supabase/api";
import { respond, unauthorized } from "@/lib/api/respond";

type Params = { params: Promise<{ id: string }> };

/**
 * Friend closet — same gate as the web page: only accepted friends
 * (or the owner) can view a user's gear.
 */
export async function GET(request: Request, { params }: Params) {
  const auth = await getApiUser(request);
  if (!auth) return unauthorized();
  if ('response' in auth) return auth.response;

  const { id } = await params;
  const search = new URL(request.url).searchParams;
  return respond(
    await getFriendClosetPage(
      id,
      auth.user.id,
      search.get("cursor") ?? undefined,
      { query: search.get('q') ?? undefined, category: search.get('category') ?? undefined },
    ),
  );
}
