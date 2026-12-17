"use client";

import type { ChatConversation, Friend } from "@/types/entities";
import type { Message } from "./MessageBubble";
import { useState, useEffect, useRef, useCallback } from "react";
import {
  sendMessage,
  getConversations,
  getMessages,
  getConversation,
  syncMessages,
  createConversation,
  markAsRead,
  editMessage,
  deleteMessage,
  reactToMessage,
  archiveConversation,
} from "@/app/actions/messages";
import { mergeMessageChanges } from "@/lib/chat-sync";
import { getFriends } from "@/app/actions/social";
import { toast } from "sonner";
import { MessageBubble } from "./MessageBubble";
import { Archive, Plus, X } from "lucide-react";
import { SocialAvatar } from "./SocialAvatar";
import {
  INBOX_CHANGED,
  refreshInbox,
  useVisiblePolling,
} from "@/lib/hooks/use-visible-polling";
import Link from "next/link";
import { ReportDialog } from "@/components/safety/ReportDialog";
import { UserSafetyControls } from "@/components/safety/UserSafetyControls";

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

type PendingDelivery = { content: string; replyId?: string; id: string; rejected?: boolean };
class DeliverySlot {
  private value: PendingDelivery | null = null;
  read() { return this.value; }
  write(value: PendingDelivery | null) { this.value = value; }
}

export function ChatInterface(props: { currentUserId: string; initialConversationId?: string }) {
  return <ChatSession key={props.currentUserId} {...props} />;
}
function ChatSession({
  currentUserId,
  initialConversationId,
}: {
  currentUserId: string;
  initialConversationId?: string;
}) {
  const [activeId, setActiveId] = useState(initialConversationId || "");
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [conversationCursor, setConversationCursor] = useState<string | null>(
    null,
  );
  const [loadingConversations, setLoadingConversations] = useState(false);
  const conversationBusy = useRef(false);
  const sidebarVersion = useRef(0);
  const mounted = useRef(true);
  const sessionRevision = useRef(0);
  const archiveBusy = useRef(new Set<string>());
  const [archiving, setArchiving] = useState<string[]>([]);
  const [deliveries] = useState(() => new Map<string, DeliverySlot>());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newChat, setNewChat] = useState(false);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [friendError, setFriendError] = useState("");
  const [loadingFriends, setLoadingFriends] = useState(false);
  const friendRequestVersion = useRef(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  const [creating, setCreating] = useState(false);
  const createBusy = useRef(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const active = conversations.find(
    (conversation) => conversation.id === activeId,
  );
  const clearPrivateInbox = useCallback((message: string) => {
    sidebarVersion.current++;
    sessionRevision.current++;
    friendRequestVersion.current++;
    setConversations([]);
    setConversationCursor(null);
    setActiveId("");
    setDrafts({});
    deliveries.clear();
    setFriends([]);
    setSelected([]);
    setGroupName("");
    setNewChat(false);
    setCreating(false);
    setLoadingFriends(false);
    setLoadingConversations(false);
    setArchiving([]);
    setLoaded(true);
    setError(message);
  }, [setDrafts, deliveries]);
  const loadConversations = useCallback(async () => {
    const version = ++sidebarVersion.current;
    try {
      const result = await getConversations(currentUserId);
      if (version !== sidebarVersion.current) return;
      if (!result.success || !result.data) {
        if ("code" in result && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || ""))
          clearPrivateInbox(result.error || "This inbox is unavailable.");
        else setError(result.error || "Could not load conversations.");
        return;
      }
      // Publish the validated page and deep link together, keeping the active
      // pane mounted while an out-of-page lookup is in flight.
      let page = result.data;
      if (activeId && !page.some((item) => item.id === activeId)) {
        const linked = await getConversation(activeId);
        if (version !== sidebarVersion.current) return;
        if (linked.success && linked.data) page = [...page, linked.data];
      }
      setConversations(page);
      setConversationCursor(result.nextCursor);
      setError("");
    } catch {
      if (version === sidebarVersion.current) setError("Could not load conversations. Try again.");
    } finally {
      if (version === sidebarVersion.current) {
        setLoaded(true);
        setLoadingConversations(false);
      }
    }
  }, [currentUserId, activeId, clearPrivateInbox]);
  useVisiblePolling(loadConversations, 15000, INBOX_CHANGED);

  const loadOlderConversations = async () => {
    if (!conversationCursor || conversationBusy.current) return;
    conversationBusy.current = true;
    const version = sidebarVersion.current;
    setLoadingConversations(true);
    try {
      const result = await getConversations(currentUserId, conversationCursor);
      if (version !== sidebarVersion.current) return;
      if (!result.success || !result.data) {
        if ("code" in result && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || ""))
          clearPrivateInbox(result.error || "This inbox is unavailable.");
        else toast.error(result.error || "Could not load conversations.");
        return;
      }
      setConversations((previous) => {
        const ids = new Set(previous.map((item) => item.id));
        return [
          ...previous,
          ...result.data.filter((item) => !ids.has(item.id)),
        ];
      });
      setConversationCursor(result.nextCursor);
    } catch {
      if (mounted.current && version === sidebarVersion.current) toast.error("Could not load conversations.");
    } finally {
      conversationBusy.current = false;
      if (mounted.current && version === sidebarVersion.current) setLoadingConversations(false);
    }
  };

  const loadFriends = useCallback(async () => {
    const version = ++friendRequestVersion.current;
    setLoadingFriends(true);
    setFriendError("");
    try {
      const result = await getFriends(currentUserId);
      if (version !== friendRequestVersion.current) return;
      if (result.success && result.data) {
        setFriends(result.data);
        const ids = new Set(result.data.map(friend => friend.id));
        setSelected(previous => previous.filter(id => ids.has(id)));
      } else if ("code" in result && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || ""))
        clearPrivateInbox(result.error || "This inbox is unavailable.");
      else setFriendError(result.error || "Could not load friends.");
    } catch {
      if (version === friendRequestVersion.current)
        setFriendError("Could not load friends. Try again.");
    } finally {
      if (version === friendRequestVersion.current) setLoadingFriends(false);
    }
  }, [currentUserId, clearPrivateInbox]);
  useEffect(() => {
    mounted.current = true;
    const session = sessionRevision;
    const owner = mounted;
    const requests = friendRequestVersion;
    const sidebar = sidebarVersion;
    return () => {
      owner.current = false;
      session.current++;
      requests.current++;
      sidebar.current++;
    };
  }, []);

  const create = async () => {
    if (!selected.length || createBusy.current) return;
    createBusy.current = true;
    const session = sessionRevision.current;
    setCreating(true);
    try {
      const result = await createConversation(
        currentUserId,
        selected,
        groupName,
      );
      if (!mounted.current || session !== sessionRevision.current) return;
      if (!result.success || !result.data) {
        if ("code" in result && result.code === "UNAUTHENTICATED")
          clearPrivateInbox(result.error || "This inbox is unavailable.");
        else {
          toast.error(result.error || "Could not start chat.");
          if ("code" in result && result.code === "FORBIDDEN") await loadFriends();
        }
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
      if (mounted.current && session === sessionRevision.current) toast.error("Could not start chat. Try again.");
    } finally {
      createBusy.current = false;
      if (mounted.current && session === sessionRevision.current) setCreating(false);
    }
  };
  const archive = async (id: string) => {
    if (archiveBusy.current.has(id)) return;
    archiveBusy.current.add(id);
    setArchiving(previous => [...previous, id]);
    const session = sessionRevision.current;
    try {
      const result = await archiveConversation(id, currentUserId);
      if (!mounted.current || session !== sessionRevision.current) return;
      if (!result.success) {
        if ("code" in result && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || ""))
          clearPrivateInbox(result.error || "This inbox is unavailable.");
        else toast.error(result.error || "Could not archive conversation.");
        return;
      }
      setConversations((previous) =>
        previous.filter((conversation) => conversation.id !== id),
      );
      setActiveId(current => current === id ? "" : current);
      refreshInbox();
    } catch {
      if (mounted.current && session === sessionRevision.current) toast.error("Could not archive conversation.");
    } finally {
      archiveBusy.current.delete(id);
      if (mounted.current && session === sessionRevision.current)
        setArchiving(previous => previous.filter(value => value !== id));
    }
  };
  return (
    <div className="@container flex h-[calc(100dvh-11rem)] min-h-0 overflow-hidden md:h-[calc(100dvh-7rem)] rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      <aside
        aria-label="Conversations"
        className={`w-full min-h-0 shrink-0 flex-col border-r border-neutral-200 dark:border-neutral-800 @min-[48rem]:flex @min-[48rem]:w-64 ${active ? "hidden" : "flex"}`}
      >
        <div className="flex items-center justify-between border-b border-neutral-200 p-4 dark:border-neutral-800">
          <h1 className="font-heading text-lg font-semibold">Messages</h1>
          <button
            aria-label={
              newChat ? "Cancel new conversation" : "New conversation"
            }
            disabled={creating}
            onClick={() => {
              if (createBusy.current) return;
              if (!newChat) void loadFriends();
              else friendRequestVersion.current++;
              setNewChat(!newChat);
              setSelected([]);
            }}
            className="rounded-lg p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            {newChat ? <X size={20} /> : <Plus size={20} />}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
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
            <fieldset disabled={creating} className="space-y-3">
              <h3 className="text-sm font-medium">Choose friends</h3>
              {friendError && (
                <div>
                  <p role="alert" className="text-sm text-red-700">
                    {friendError}
                  </p>
                  <button
                    onClick={() => void loadFriends()}
                    className="mt-2 text-sm text-emerald-700"
                  >
                    Try again
                  </button>
                </div>
              )}
              {loadingFriends && (
                <p role="status" className="text-sm text-neutral-500">
                  Loading friends…
                </p>
              )}
              {!loadingFriends && !friendError && !friends.length && (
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
                  onClick={() => {
                    if (createBusy.current) return;
                    setSelected((previous) =>
                      previous.includes(friend.id)
                        ? previous.filter((id) => id !== friend.id)
                        : [...previous, friend.id],
                    );
                  }}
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
                    onChange={(event) => {
                      if (!createBusy.current) setGroupName(event.target.value);
                    }}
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
            </fieldset>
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
                      disabled={archiving.includes(conversation.id)}
                      title="Archive conversation"
                      onClick={() => void archive(conversation.id)}
                      className="mr-1 rounded-lg p-2 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                    >
                      <Archive size={16} />
                    </button>
                  </div>
                );
              })}
              {conversationCursor && (
                <button
                  className="secondary-button w-full text-sm"
                  disabled={loadingConversations}
                  onClick={() => void loadOlderConversations()}
                >
                  {loadingConversations
                    ? "Loading…"
                    : "Load more conversations"}
                </button>
              )}
            </div>
          )}
        </div>
      </aside>
      {active ? (
        <ConversationPane
          key={active.id}
          conversation={active}
          currentUserId={currentUserId}
          deliveries={deliveries}
          draft={drafts[active.id] || ""}
          setDraft={(value) =>
            setDrafts((previous) => ({ ...previous, [active.id]: value }))
          }
          back={() => setActiveId("")}
        />
      ) : (
        <div className="hidden flex-1 items-center justify-center p-6 text-center text-sm text-neutral-500 @min-[48rem]:flex">
          {activeId && loaded
            ? "This conversation is unavailable. Choose another conversation."
            : "Choose a conversation or start a new one."}
        </div>
      )}
    </div>
  );
}

function ConversationPane({
  deliveries,
  conversation,
  currentUserId,
  draft,
  setDraft,
  back,
}: {
  deliveries: Map<string, DeliverySlot>;
  conversation: ChatConversation;
  currentUserId: string;
  draft: string;
  setDraft: (value: string) => void;
  back: () => void;
}) {
  const [pendingSendRef] = useState(() => {
    const slot = deliveries.get(conversation.id) ?? new DeliverySlot();
    deliveries.set(conversation.id, slot);
    return slot;
  });
  const [messages, setMessages] = useState<Message[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const denied = useRef(false);
  const operationGeneration = useRef(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [reply, setReply] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [composerNotice, setComposerNotice] = useState("");
  const [editUnavailable, setEditUnavailable] = useState(false);
  const composer = useRef({ reply, editing });
  useEffect(() => { composer.current = { reply, editing }; }, [reply, editing]);
  const unavailableEdit = useRef(false);
  const composeBeforeEdit = useRef<{
    draft: string;
    reply: Message | null;
  } | null>(null);
  const originalDraftSetter = useRef(setDraft);
  const sendBusy = useRef(false);
  const sendOperation = useRef<{ token: symbol; deliveryId: string | null } | null>(null);
  useEffect(
    () => () => {
      if (composeBeforeEdit.current)
        originalDraftSetter.current(composeBeforeEdit.current.draft);
    },
    [],
  );
  const cancelEditing = () => {
    unavailableEdit.current = false;
    setEditUnavailable(false);
    setComposerNotice("");
    const original = composeBeforeEdit.current;
    composeBeforeEdit.current = null;
    setDraft(original?.draft || "");
    composer.current = { reply: original?.reply || null, editing: null };
    setReply(original?.reply || null);
    setEditing(null);
  };
  const [reportingMessage, setReportingMessage] = useState<Message | null>(
    null,
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const input = inputRef.current;
    if (input) {
      input.style.height = "auto";
      input.style.height = `${Math.min(Math.max(input.scrollHeight, 44), 160)}px`;
    }
  }, [draft]);
  const requestVersion = useRef(0);
  const readThrough = useRef("");
  const readingId = useRef("");
  const loadedMessages = useRef<Message[]>([]);
  const revision = useRef<string | undefined>(undefined);
  const syncBusy = useRef(false);
  const olderBusy = useRef(false);
  useEffect(() => {
    loadedMessages.current = messages;
  }, [messages]);
  const [retryDelivery, setRetryDelivery] = useState(() => !!pendingSendRef.read());
  const [deliveryRejected, setDeliveryRejected] = useState(() => !!pendingSendRef.read()?.rejected);
  const deliveryBlocked = useRef(!!pendingSendRef.read()?.rejected);
  const currentDraft = useRef(draft);
  useEffect(() => { currentDraft.current = draft; }, [draft]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const version = requestVersion;
    return () => {
      mounted.current = false;
      version.current++;
    };
  }, []);
  const clearPrivateMessages = useCallback((message: string) => {
    operationGeneration.current++;
    requestVersion.current++;
    denied.current = true;
    setAccessDenied(true);
    loadedMessages.current = [];
    setMessages([]);
    setCursor(null);
    revision.current = undefined;
    composer.current = { reply: null, editing: null };
    setReply(null);
    setEditing(null);
    setReportingMessage(null);
    setComposerNotice("");
    setEditUnavailable(false);
    unavailableEdit.current = false;
    composeBeforeEdit.current = null;
    pendingSendRef.write(null);
    setRetryDelivery(false);
    deliveryBlocked.current = false;
    setDeliveryRejected(false);
    originalDraftSetter.current("");
    setLoaded(true);
    setError(message);
  }, [pendingSendRef]);
  const markVisibleRead = useCallback(
    async (latest?: Message) => {
      const scroll = scrollRef.current;
      if (
        denied.current ||
        !latest ||
        !scroll ||
        scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight >= 100 ||
        document.visibilityState === "hidden" ||
        latest.id === readThrough.current ||
        latest.id === readingId.current
      )
        return;
      const generation = operationGeneration.current;
      readingId.current = latest.id;
      try {
        const result = await markAsRead(
          conversation.id,
          currentUserId,
          latest.id,
        );
        if (!mounted.current || denied.current || generation !== operationGeneration.current) return;
        if (!result.success && "code" in result && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || ""))
          clearPrivateMessages(result.error || "This conversation is unavailable.");
        if (result.success) {
          readThrough.current = latest.id;
          refreshInbox();
        }
      } catch {
        /* Read status will retry when the visible conversation refreshes. */
      } finally {
        readingId.current = "";
      }
    },
    [conversation.id, currentUserId, clearPrivateMessages],
  );
  const refresh = useCallback(async () => {
    if (syncBusy.current || olderBusy.current) return;
    syncBusy.current = true;
    const version = ++requestVersion.current;
    const nearBottom =
      !scrollRef.current ||
      scrollRef.current.scrollHeight -
        scrollRef.current.scrollTop -
        scrollRef.current.clientHeight <
        100;
    try {
      // Bound catch-up work per tick; the next tick resumes the delivered cursor.
      for (let page = 0; page < 5; page++) {
        const initial = revision.current === undefined;
        const result = await syncMessages(conversation.id, revision.current);
        if (!mounted.current || version !== requestVersion.current) return;
        if (!result.success) {
          if (
            "code" in result &&
            ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || "")
          ) {
            clearPrivateMessages(result.error || "This conversation is unavailable.");
          }
          setError(result.error || "Could not load messages.");
          return;
        }
        denied.current = false;
        setAccessDenied(false);
        const next =
          initial || result.reset
            ? result.data
            : mergeMessageChanges(
                loadedMessages.current,
                result.data,
                result.createdIds,
                result.removedIds,
              );
        const delivery = pendingSendRef.read();
        if (delivery && result.data.some(message => message.senderId === currentUserId && message.clientMessageId === delivery.id)) {
          pendingSendRef.write(null);
          if (sendOperation.current?.deliveryId === delivery.id) {
            sendOperation.current = null;
            sendBusy.current = false;
            setSending(false);
          }
          setRetryDelivery(false);
          deliveryBlocked.current = false;
          setDeliveryRejected(false);
          if (!composer.current.editing && currentDraft.current.trim() === delivery.content) {
            currentDraft.current = "";
            originalDraftSetter.current("");
            composer.current.reply = null;
            setReply(null);
          }
          setComposerNotice("Your previous message was delivered.");
        }
        // Composer targets may be older than the loaded window. Only an explicit
        // deletion invalidates them; an absent target in a reset is not proof.
        const changed = new Map(result.data.map(message => [message.id, message]));
        const removed = new Set(result.removedIds);
        const targetDeleted = (target: Message) => removed.has(target.id) || !!changed.get(target.id)?.deletedAt;
        const currentReply = composer.current.reply;
        if (currentReply) {
          if (targetDeleted(currentReply)) {
            composer.current.reply = null;
            setReply(null);
            setComposerNotice("The message you were replying to was deleted. Your draft is kept.");
          } else if (changed.has(currentReply.id)) {
            composer.current.reply = changed.get(currentReply.id)!;
            setReply(composer.current.reply);
          }
        }
        const savedReply = composeBeforeEdit.current?.reply;
        if (savedReply && targetDeleted(savedReply)) composeBeforeEdit.current!.reply = null;
        else if (savedReply && changed.has(savedReply.id)) composeBeforeEdit.current!.reply = changed.get(savedReply.id)!;
        const currentEdit = composer.current.editing;
        if (currentEdit && targetDeleted(currentEdit)) {
          unavailableEdit.current = true;
          setEditUnavailable(true);
          setComposerNotice("This message was deleted. Your edit text is kept. Cancel the edit to return to your previous draft.");
        }
        loadedMessages.current = next;
        setMessages(next);
        revision.current = result.cursor;
        if (initial || result.reset) setCursor(result.nextCursor);
        if (result.reset)
          toast.info(
            "Message history refreshed. Load older messages to continue reading.",
          );
        setLoaded(true);
        setError("");
        if (!result.hasMore) break;
      }
      if (nearBottom) {
        requestAnimationFrame(() => {
          if (mounted.current && scrollRef.current)
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        });
        await markVisibleRead(loadedMessages.current.at(-1));
      }
    } catch {
      if (mounted.current) setError("Could not load messages. Try again.");
    } finally {
      syncBusy.current = false;
    }
  }, [conversation.id, currentUserId, pendingSendRef, markVisibleRead, clearPrivateMessages]);
  useVisiblePolling(refresh, 3000);

  const older = async () => {
    if (denied.current || !cursor || olderBusy.current || syncBusy.current)
      return;
    const generation = operationGeneration.current;
    olderBusy.current = true;
    setLoadingOlder(true);
    const height = scrollRef.current?.scrollHeight || 0;
    try {
      const result = await getMessages(conversation.id, cursor);
      if (!mounted.current || denied.current || generation !== operationGeneration.current) return;
      if (!result.success) {
        if ("code" in result && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || ""))
          clearPrivateMessages(result.error || "This conversation is unavailable.");
        else toast.error(result.error || "Could not load older messages.");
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
        if (mounted.current && !denied.current && generation === operationGeneration.current && scrollRef.current)
          scrollRef.current.scrollTop +=
            scrollRef.current.scrollHeight - height;
      });
    } catch {
      if (mounted.current && !denied.current && generation === operationGeneration.current) toast.error("Could not load older messages.");
    } finally {
      olderBusy.current = false;
      if (mounted.current) setLoadingOlder(false);
    }
  };
  const send = async (withoutReply = false) => {
    if (denied.current || unavailableEdit.current || (!draft.trim() && !pendingSendRef.read()) || sendBusy.current || (deliveryBlocked.current && !withoutReply)) return;
    if (withoutReply) {
      pendingSendRef.write(null);
      setRetryDelivery(false);
      deliveryBlocked.current = false;
      setDeliveryRejected(false);
      composer.current.reply = null;
      setReply(null);
    }
    const generation = operationGeneration.current;
    sendBusy.current = true;
    const token = Symbol("send");
    sendOperation.current = { token, deliveryId: null };
    const content = draft.trim();
    setSending(true);
    try {
      if (!editing && !pendingSendRef.read())
        pendingSendRef.write({ content, replyId: withoutReply ? undefined : reply?.id, id: crypto.randomUUID() });
      const delivery = editing ? null : pendingSendRef.read();
      sendOperation.current = { token, deliveryId: delivery?.id ?? null };
      const result = editing
        ? await editMessage(editing.id, currentUserId, content)
        : await sendMessage(conversation.id, currentUserId, delivery!.content, delivery!.replyId, delivery!.id);
      if (!mounted.current || denied.current || generation !== operationGeneration.current || sendOperation.current?.token !== token) return;
      if (!result.success) {
        if (delivery && pendingSendRef.read() !== delivery) return;
        if (editing && "code" in result && result.code === "CONFLICT") {
          unavailableEdit.current = true;
          setEditUnavailable(true);
          setComposerNotice("This message was deleted. Your edit text is kept. Cancel the edit to return to your previous draft.");
        }
        if (delivery?.replyId && "code" in result && result.code === "BAD_REQUEST") {
          pendingSendRef.write({ ...delivery, rejected: true });
          deliveryBlocked.current = true;
          setDeliveryRejected(true);
          setComposerNotice("Your reply was not delivered. You can send your draft without a reply.");
        }
        if ("code" in result && ["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || ""))
          clearPrivateMessages(result.error || "This conversation is unavailable.");
        else {
          if (delivery) setRetryDelivery(true);
          if (delivery && "code" in result && ["BAD_REQUEST", "RATE_LIMITED"].includes(result.code || "") && !deliveryBlocked.current)
          {
            pendingSendRef.write(null);
            setRetryDelivery(false);
          }
          toast.error(result.error || "Could not send your message. Your draft is saved.");
        }
        return;
      }
      if (delivery && pendingSendRef.read() !== delivery) return;
      if (editing) cancelEditing();
      else if (currentDraft.current.trim() === delivery!.content) {
        currentDraft.current = "";
        setDraft("");
        composer.current.reply = null;
        setReply(null);
        setComposerNotice("");
      }
      if (!editing) {
        pendingSendRef.write(null);
        setRetryDelivery(false);
      }
      deliveryBlocked.current = false;
      setDeliveryRejected(false);
      setEditing(null);
      await refresh();
      if (!mounted.current || denied.current || generation !== operationGeneration.current) return;
      refreshInbox();
      requestAnimationFrame(() => {
        if (!mounted.current || denied.current || generation !== operationGeneration.current) return;
        if (scrollRef.current)
          scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        inputRef.current?.focus();
      });
    } catch {
      if (mounted.current && !denied.current && generation === operationGeneration.current && sendOperation.current?.token === token && (editing || pendingSendRef.read())) {
        if (!editing) setRetryDelivery(true);
        setComposerNotice("Delivery is unconfirmed. Retry sends the same message; your draft is kept.");
        toast.error("Could not send your message. Your draft is saved.");
      }
    } finally {
      if (sendOperation.current?.token === token) {
        sendOperation.current = null;
        sendBusy.current = false;
        if (mounted.current) setSending(false);
      }
    }
  };
  const mutations = useRef(new Set<string>());
  const mutate = async (
    key: string,
    operation: () => Promise<{ success: boolean; error?: string; code?: string }>,
  ) => {
    if (!mounted.current || denied.current || mutations.current.has(key)) return;
    mutations.current.add(key);
    const generation = operationGeneration.current;
    try {
      const result = await operation();
      if (!mounted.current || denied.current || generation !== operationGeneration.current) return;
      if (!result.success) {
        if (["FORBIDDEN", "UNAUTHENTICATED"].includes(result.code || ""))
          clearPrivateMessages(result.error || "This conversation is unavailable.");
        else {
          toast.error(result.error || "Could not update message.");
          if (result.code === "CONFLICT") await refresh();
        }
        return;
      }
      await refresh();
      if (mounted.current && !denied.current && generation === operationGeneration.current) refreshInbox();
    } catch {
      if (mounted.current && !denied.current && generation === operationGeneration.current) toast.error("Could not update message.");
    } finally {
      mutations.current.delete(key);
    }
  };
  const meta = conversationMeta(conversation, currentUserId);
  const otherParticipant = conversation.isGroup
    ? null
    : conversation.participants.find(
        (participant) => participant.user.id !== currentUserId,
      )?.user;
  return (
    <section
      aria-label={`Chat with ${meta.name}`}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-neutral-200 px-3 py-2 dark:border-neutral-800">
        <button
          aria-label="Back to conversations"
          onClick={back}
          className="min-h-11 shrink-0 rounded-md px-2 text-sm @min-[48rem]:hidden"
        >
          Back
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
      {otherParticipant && (
        <div className="shrink-0 border-b border-neutral-200 px-3 dark:border-neutral-800">
          <UserSafetyControls
            key={otherParticipant.id}
            userId={otherParticipant.id}
            name={meta.name}
            onChanged={(blocked) => {
              if (blocked) {
                back();
                refreshInbox();
              }
            }}
          />
        </div>
      )}
      {reportingMessage && (
        <ReportDialog
          key={reportingMessage.id}
          open
          onClose={() => setReportingMessage(null)}
          targetType="MESSAGE"
          targetId={reportingMessage.id}
          targetLabel="this message"
        />
      )}
      <div
        ref={scrollRef}
        aria-label="Message history"
        onScroll={() => void markVisibleRead(messages.at(-1))}
        className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-4"
      >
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
        {loaded && !accessDenied && !messages.length && (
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
              if (sendBusy.current || pendingSendRef.read()) return;
              if (composeBeforeEdit.current) {
                setDraft(composeBeforeEdit.current.draft);
                composeBeforeEdit.current = null;
              }
              setComposerNotice("");
              unavailableEdit.current = false;
              setEditUnavailable(false);
              composer.current = { reply: value, editing: null };
              setReply(value);
              setEditing(null);
              inputRef.current?.focus();
            }}
            onEdit={(value) => {
              if (sendBusy.current || pendingSendRef.read()) return;
              if (!composeBeforeEdit.current)
                composeBeforeEdit.current = { draft, reply };
              setComposerNotice("");
              unavailableEdit.current = false;
              setEditUnavailable(false);
              composer.current = { reply: null, editing: value };
              setEditing(value);
              setReply(null);
              setDraft(value.content);
              inputRef.current?.focus();
            }}
            onDelete={(value) =>
              void mutate(`delete:${value.id}`, () => deleteMessage(value.id, currentUserId))
            }
            onReact={(id, emoji) =>
              void mutate(JSON.stringify(["reaction", id, emoji]), () => reactToMessage(id, currentUserId, emoji))
            }
            onReport={setReportingMessage}
          />
        ))}
      </div>
      <div className="shrink-0 border-t border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
        {composerNotice && <p role="status" className="mb-2 text-sm text-neutral-500">{composerNotice}</p>}
        {deliveryRejected && <button type="button" disabled={sending || accessDenied || !draft.trim()} className="secondary-button mb-2" onClick={() => void send(true)}>Send without reply</button>}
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
              disabled={sending}
              onClick={() => {
                if (editing) cancelEditing();
                else { composer.current.reply = null; setReply(null); setComposerNotice(""); }
                inputRef.current?.focus();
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
            rows={1}
            disabled={sending || accessDenied}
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
            className="min-h-11 min-w-0 flex-1 resize-none overflow-y-auto rounded-md border border-neutral-200 bg-white px-3 py-2.5 text-sm leading-5 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
          />
          <button
            type="submit"
            aria-label={editing ? "Save message" : retryDelivery ? "Retry delivery" : "Send message"}
            disabled={(!draft.trim() && !retryDelivery) || sending || accessDenied || editUnavailable || deliveryRejected}
            className="primary-button min-h-11 shrink-0 px-4 py-2.5"
          >
            {sending ? "Sending…" : editing ? "Save" : retryDelivery ? "Retry delivery" : "Send"}
          </button>
        </form>
        <p className="mt-1 text-xs text-neutral-500">
          Enter to send · Shift + Enter for a new line
        </p>
      </div>
    </section>
  );
}
