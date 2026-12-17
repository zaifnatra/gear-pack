import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { unstable_rethrow } from "next/navigation";

// React cache is scoped to the server render request, never shared between users.
export const getCurrentUser = cache(async () => {
  try {
    const supabase = await createClient({ timeoutMs: 8_000 });
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error) {
      if (error.name === "AuthSessionMissingError" ||
        (error.name === "AuthApiError" && [400, 401, 403].includes(error.status ?? 0)))
        return null;
      throw error;
    }
    return user;
  } catch (error) {
    unstable_rethrow(error);
    throw new Error("Authentication is temporarily unavailable. Please try again.");
  }
});
export const getAccountProfile = cache(async (userId: string) =>
  prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      avatarUrl: true,
      username: true,
      fullName: true,
      isPaid: true,
    },
  }),
);
