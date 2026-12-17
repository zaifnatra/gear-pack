import { getCurrentUser } from "@/lib/server-session";
import { redirect } from "next/navigation";
import { ChatInterface } from "@/components/social/ChatInterface";

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const [{ id }, user] = await Promise.all([searchParams, getCurrentUser()]);

  if (!user) {
    const next = id
      ? `/dashboard/messages?${new URLSearchParams({ id })}`
      : "/dashboard/messages";
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  return (
    <div className="h-full">
      <ChatInterface
        key={`${user.id}:${id || ""}`}
        currentUserId={user.id}
        initialConversationId={id}
      />
    </div>
  );
}
