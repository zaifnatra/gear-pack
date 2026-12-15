"use client";

import type { ChatConversation, Friend } from "@/types/entities";
import type { Message } from "./MessageBubble";
import { useState, useEffect, useRef, useCallback } from "react";
import {
  sendMessage,
  getConversations,
  getMessages,
  getMessage,
  createConversation,
  markAsRead,
  editMessage,
  deleteMessage,
  reactToMessage,
  archiveConversation,
} from "@/app/actions/messages";
import { getFriends } from "@/app/actions/social";
import { toast } from "sonner";
import { MessageBubble } from "./MessageBubble";
import { ArrowLeft, Archive, Plus, X } from "lucide-react";
import { SocialAvatar } from "./SocialAvatar";
import {
  INBOX_CHANGED,
  refreshInbox,
  useVisiblePolling,
} from "@/lib/hooks/use-visible-polling";
import Link from "next/link";

function conversationMeta(conversation: ChatConversation, userId: string) {
  const other = conversation.participants.find(
    (participant) => participant.user.id !== userId,
  )?.user;
  return {
    name: conversation.isGroup
      ? conversation.name || "Group chat"
      : other?.fullName || other?.username || "Conversation",
    avatar: conversation.isGroup ? null : other?.avatarUrl,
  };
}

export function ChatInterface({
  currentUserId,
  initialConversationId,
}: {
  currentUserId: string;
  initialConversationId?: string;
}) {
  const [activeId, setActiveId] = useState(initialConversationId || "");
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newChat, setNewChat] = useState(false);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const active = conversations.find(
    (conversation) => conversation.id === activeId,
  );
  const loadConversations = useCallback(async () => {
    try {
      const result = await getConversations(currentUserId);
      if (!result.success || !result.data) {
        setError(result.error || "Could not load conversations.");
        return;
      }
      setConversations(result.data);
      setError("");
    } catch {
      setError("Could not load conversations. Try again.");
    } finally {
      setLoaded(true);
    }
  }, [currentUserId]);
  useVisiblePolling(loadConversations, 15000, INBOX_CHANGED);

  useEffect(() => {
    if (!newChat) return;
    let active = true;
    getFriends(currentUserId)
      .then((result) => {
        if (!active) return;
        if (result.success && result.data) setFriends(result.data);
        else setError(result.error || "Could not load friends.");
      })
      .catch(() => {
        if (active) setError("Could not load friends.");
      });
    return () => {
      active = false;
    };
  }, [newChat, currentUserId]);

  const create = async () => {
    if (!selected.length || creating) return;
    setCreating(true);
    try {
      const result = await createConversation(
        currentUserId,
        selected,
        groupName,
      );
      if (!result.success || !result.data) {
        toast.error(result.error || "Could not start chat.");
        return;
      }
      const conversation = result.data;
      setConversations((previous) => [
        conversation,
        ...previous.filter((item) => item.id !== conversation.id),
      ]);
      setActiveId(conversation.id);
      setNewChat(false);
      setSelected([]);
      setGroupName("");
    } catch {
      toast.error("Could not start chat. Try again.");
    } finally {
      setCreating(false);
    }
  };
  const archive = async (id: string) => {
    try {
      const result = await archiveConversation(id, currentUserId);
      if (!result.success) {
        toast.error(result.error || "Could not archive conversation.");
        return;
      }
      setConversations((previous) =>
        previous.filter((conversation) => conversation.id !== id),
      );
      if (activeId === id) setActiveId("");
      refreshInbox();
    } catch {
      toast.error("Could not archive conversation.");
    }
  };
  return (
    <div className="flex h-[calc(100dvh-12rem)] min-h-96 overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      <aside
        aria-label="Conversations"
        className={`w-full min-h-0 shrink-0 flex-col border-r border-neutral-200 dark:border-neutral-800 md:flex md:w-72 ${active ? "hidden" : "flex"}`}
      >
        <div className="flex items-center justify-between border-b border-neutral-200 p-4 dark:border-neutral-800">
          <h2 className="font-heading font-semibold">Messages</h2>
          <button
            aria-label={
              newChat ? "Cancel new conversation" : "New conversation"
            }
            onClick={() => {
              setNewChat(!newChat);
              setSelected([]);
            }}
            className="rounded-lg p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            {newChat ? <X size={20} /> : <Plus size={20} />}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          {error && (
            <div className="mb-3">
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
              <button
                onClick={() => void loadConversations()}
                className="mt-2 text-sm text-emerald-700"
              >
                Try again
              </button>
            </div>
          )}
          {newChat ? (
            <div className="space-y-3">
              <h3 className="text-sm font-medium">Choose friends</h3>
              {!friends.length && (
                <p className="text-sm text-neutral-500">
                  Add a friend first, or open a trip’s crew chat.{" "}
                  <Link
                    href="/dashboard/social"
                    className="text-emerald-700 underline"
                  >
                    Find friends
                  </Link>
                </p>
              )}
              {friends.map((friend) => (
                <button
                  key={friend.id}
                  aria-pressed={selected.includes(friend.id)}
                  onClick={() =>
                    setSelected((previous) =>
                      previous.includes(friend.id)
                        ? previous.filter((id) => id !== friend.id)
                        : [...previous, friend.id],
                    )
                  }
                  className={`flex w-full items-center gap-3 rounded-lg p-3 text-left ${selected.includes(friend.id) ? "bg-emerald-100 dark:bg-emerald-950" : "hover:bg-neutral-100 dark:hover:bg-neutral-800"}`}
                >
                  <SocialAvatar
                    src={friend.avatarUrl}
                    name={friend.fullName || friend.username}
                    size="sm"
                  />
                  {friend.fullName || friend.username}
                </button>
              ))}
              {selected.length > 1 && (
                <label className="block text-sm">
                  Group name (optional)
                  <input
                    value={groupName}
                    maxLength={100}
                    onChange={(event) => setGroupName(event.target.value)}
                    className="field mt-2"
                  />
                </label>
              )}
              {selected.length > 0 && (
                <button
                  disabled={creating}
                  onClick={create}
                  className="primary-button w-full"
                >
                  {creating ? "Starting…" : `Start Chat (${selected.length})`}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {!loaded && (
                <p role="status" className="p-4 text-sm text-neutral-500">
                  Loading conversations…
                </p>
              )}
              {loaded && !error && !conversations.length && (
                <p className="p-4 text-sm text-neutral-500">
                  No conversations yet. Start with a friend or open your trip’s
                  crew chat.
                </p>
              )}
              {conversations.map((conversation) => {
                const meta = conversationMeta(conversation, currentUserId);
                const last = conversation.messages?.[0];
                const participant = conversation.participants.find(
                  (item) => item.userId === currentUserId,
                );
                const unread =
                  last &&
                  !last.deletedAt &&
                  last.senderId !== currentUserId &&
                  participant &&
                  (last.sequence != null
                    ? last.sequence > participant.lastReadSequence
                    : new Date(last.createdAt) >
                      new Date(participant.lastReadAt));
                return (
                  <div
                    key={conversation.id}
                    className={`group flex items-center rounded-xl ${activeId === conversation.id ? "bg-emerald-50 dark:bg-emerald-950" : "hover:bg-neutral-50 dark:hover:bg-neutral-800"}`}
                  >
                    <button
                      aria-label={`Open ${meta.name}`}
                      onClick={() => {
                        setActiveId(conversation.id);
                        setNewChat(false);
                      }}
                      aria-pressed={activeId === conversation.id}
                      className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left"
                    >
                      <SocialAvatar
                        src={meta.avatar}
                        name={meta.name}
                        isGroup={conversation.isGroup}
                        size="sm"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">
                          {meta.name}
                          {unread && (
                            <span className="ml-2 text-emerald-700">
                              •<span className="sr-only">Unread</span>
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-xs text-neutral-500">
                          {drafts[conversation.id]
                            ? `Draft: ${drafts[conversation.id]}`
                            : last?.content || "No messages yet"}
                        </span>
                      </span>
                    </button>
                    <button
                      aria-label={`Archive ${meta.name}`}
                      title="Archive conversation"
                      onClick={() => void archive(conversation.id)}
                      className="mr-1 rounded-lg p-2 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                    >
                      <Archive size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
      {active ? (
        <ConversationPane
          key={active.id}
          conversation={active}
          currentUserId={currentUserId}
          draft={drafts[active.id] || ""}
          setDraft={(value) =>
            setDrafts((previous) => ({ ...previous, [active.id]: value }))
          }
          back={() => setActiveId("")}
        />
      ) : (
        <div className="hidden flex-1 items-center justify-center p-6 text-center text-sm text-neutral-500 md:flex">
          {activeId && loaded
            ? "This conversation is unavailable. Choose another conversation."
            : "Choose a conversation or start a new one."}
        </div>
      )}
    </div>
  );
}

function ConversationPane({
  conversation,
  currentUserId,
  draft,
  setDraft,
  back,
}: {
  conversation: ChatConversation;
  currentUserId: string;
  draft: string;
  setDraft: (value: string) => void;
  back: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [reply, setReply] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const requestVersion = useRef(0);
  const readThrough = useRef("");
  const initialized = useRef(false);
  const pendingSend = useRef<{
    content: string;
    replyId?: string;
    id: string;
  } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const version = requestVersion;
    return () => {
      mounted.current = false;
      version.current++;
    };
  }, []);
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const result = await getMessages(conversation.id);
      if (!mounted.current || version !== requestVersion.current) return;
      if (!result.success) {
        setError(result.error || "Could not load messages.");
        return;
      }
      const nearBottom =
        !scrollRef.current ||
        scrollRef.current.scrollHeight -
          scrollRef.current.scrollTop -
          scrollRef.current.clientHeight <
          100;
      setMessages((previous) => {
        const latest = result.data || [];
        const ids = new Set(latest.map((message) => message.id));
        return [
          ...previous.filter((message) => !ids.has(message.id)),
          ...latest,
        ].sort((a, b) =>
          a.sequence != null && b.sequence != null
            ? a.sequence - b.sequence
            : new Date(a.createdAt).getTime() -
                new Date(b.createdAt).getTime() || a.id.localeCompare(b.id),
        );
      });
      if (!initialized.current) setCursor(result.nextCursor || null);
      initialized.current = true;
      setLoaded(true);
      setError("");
      if (nearBottom)
        requestAnimationFrame(() => {
          if (scrollRef.current)
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        });
      const latest = result.data?.at(-1);
      if (
        latest &&
        latest.id !== readThrough.current &&
        document.visibilityState !== "hidden"
      ) {
        const marked = await markAsRead(
          conversation.id,
          currentUserId,
          latest.id,
        );
        if (marked.success) {
          readThrough.current = latest.id;
          refreshInbox();
        }
      }
    } catch {
      if (mounted.current) setError("Could not load messages. Try again.");
    }
  }, [conversation.id, currentUserId]);
  useVisiblePolling(refresh, 3000);

  const older = async () => {
    if (!cursor || loadingOlder) return;
    setLoadingOlder(true);
    const height = scrollRef.current?.scrollHeight || 0;
    try {
      const result = await getMessages(conversation.id, cursor);
      if (!mounted.current) return;
      if (!result.success) {
        toast.error(result.error || "Could not load older messages.");
        return;
      }
      setMessages((previous) => {
        const ids = new Set(previous.map((message) => message.id));
        return [
          ...result.data.filter((message) => !ids.has(message.id)),
          ...previous,
        ];
      });
      setCursor(result.nextCursor || null);
      requestAnimationFrame(() => {
        if (scrollRef.current)
          scrollRef.current.scrollTop +=
            scrollRef.current.scrollHeight - height;
      });
    } catch {
      toast.error("Could not load older messages.");
    } finally {
      if (mounted.current) setLoadingOlder(false);
    }
  };
  const send = async () => {
    if (!draft.trim() || sending) return;
    const content = draft.trim();
    setSending(true);
    try {
      if (
        !pendingSend.current ||
        pendingSend.current.content !== content ||
        pendingSend.current.replyId !== reply?.id
      )
        pendingSend.current = {
          content,
          replyId: reply?.id,
          id: crypto.randomUUID(),
        };
      const result = editing
        ? await editMessage(editing.id, currentUserId, content)
        : await sendMessage(
            conversation.id,
            currentUserId,
            content,
            reply?.id,
            pendingSend.current.id,
          );
      if (!result.success) {
        toast.error(
          result.error || "Could not send your message. Your draft is saved.",
        );
        return;
      }
      if (editing) {
        const latest = await getMessage(editing.id);
        if (latest.success && latest.data && mounted.current)
          setMessages((previous) =>
            previous.map((message) =>
              message.id === editing.id ? latest.data! : message,
            ),
          );
      }
      setDraft("");
      pendingSend.current = null;
      if (!mounted.current) return;
      setReply(null);
      setEditing(null);
      await refresh();
      refreshInbox();
      requestAnimationFrame(() => {
        if (scrollRef.current)
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        inputRef.current?.focus();
      });
    } catch {
      toast.error("Could not send your message. Your draft is saved.");
    } finally {
      if (mounted.current) setSending(false);
    }
  };
  const mutate = async (
    id: string,
    operation: Promise<{ success: boolean; error?: string }>,
  ) => {
    try {
      const result = await operation;
      if (!result.success) {
        toast.error(result.error || "Could not update message.");
        return;
      }
      const latest = await getMessage(id);
      if (latest.success && latest.data && mounted.current)
        setMessages((previous) =>
          previous.map((message) =>
            message.id === id ? latest.data! : message,
          ),
        );
      else await refresh();
      refreshInbox();
    } catch {
      toast.error("Could not update message.");
    }
  };
  const meta = conversationMeta(conversation, currentUserId);
  return (
    <section
      aria-label={`Chat with ${meta.name}`}
      className="flex min-w-0 flex-1 flex-col"
    >
      <header className="flex items-center gap-3 border-b border-neutral-200 p-4 dark:border-neutral-800">
        <button
          aria-label="Back to conversations"
          onClick={back}
          className="rounded-lg p-2 md:hidden"
        >
          <ArrowLeft size={20} />
        </button>
        <SocialAvatar
          src={meta.avatar}
          name={meta.name}
          isGroup={conversation.isGroup}
          size="sm"
        />
        <h2 className="min-w-0 truncate font-heading font-semibold">
          {meta.name}
        </h2>
      </header>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-4">
        {error && (
          <div className="mb-4">
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
            <button
              onClick={() => void refresh()}
              className="mt-2 text-sm text-emerald-700"
            >
              Try again
            </button>
          </div>
        )}
        {!loaded && !error && (
          <p role="status" className="text-sm text-neutral-500">
            Loading messages…
          </p>
        )}
        {cursor && (
          <button
            onClick={older}
            disabled={loadingOlder}
            className="secondary-button mb-4 w-full text-sm"
          >
            {loadingOlder ? "Loading…" : "Load older messages"}
          </button>
        )}
        {loaded && !messages.length && (
          <p className="text-sm text-neutral-500">Start the conversation.</p>
        )}
        {messages.map((message, index) => (
          <MessageBubble
            key={message.id}
            message={message}
            isMe={message.senderId === currentUserId}
            isGroup={conversation.isGroup}
            showAvatar={
              index === 0 || messages[index - 1].senderId !== message.senderId
            }
            onReply={(value) => {
              setReply(value);
              setEditing(null);
              inputRef.current?.focus();
            }}
            onEdit={(value) => {
              setEditing(value);
              setReply(null);
              setDraft(value.content);
              inputRef.current?.focus();
            }}
            onDelete={(value) =>
              void mutate(value.id, deleteMessage(value.id, currentUserId))
            }
            onReact={(id, emoji) =>
              void mutate(id, reactToMessage(id, currentUserId, emoji))
            }
          />
        ))}
      </div>
      <div className="border-t border-neutral-200 p-3 dark:border-neutral-800">
        {(reply || editing) && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-neutral-100 p-3 text-sm dark:bg-neutral-800">
            <span className="min-w-0 truncate">
              {editing
                ? "Editing message"
                : `Replying to ${reply?.sender.username}`}
              : {editing?.content || reply?.content}
            </span>
            <button
              aria-label="Cancel reply or edit"
              onClick={() => {
                if (editing) setDraft("");
                setReply(null);
                setEditing(null);
              }}
              className="rounded-lg p-2"
            >
              <X size={16} />
            </button>
          </div>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          className="flex items-end gap-2"
        >
          <textarea
            ref={inputRef}
            aria-label="Message"
            value={draft}
            maxLength={5000}
            rows={2}
            disabled={sending}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void send();
              }
            }}
            placeholder="Message…"
            className="field min-w-0 flex-1 resize-none"
          />
          <button
            type="submit"
            aria-label={editing ? "Save message" : "Send message"}
            disabled={!draft.trim() || sending}
            className="primary-button"
          >
            {sending ? "Sending…" : editing ? "Save" : "Send"}
          </button>
        </form>
        <p className="mt-1 text-xs text-neutral-500">
          Enter to send · Shift + Enter for a new line
        </p>
      </div>
    </section>
  );
}
