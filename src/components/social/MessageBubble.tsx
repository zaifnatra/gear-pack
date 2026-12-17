"use client";

import { format } from "date-fns";
import { Edit2, Trash2, Reply, Smile, MoreHorizontal, Flag } from "lucide-react";
import { cn } from "@/lib/utils";
import { SocialAvatar } from "./SocialAvatar";

interface Reaction {
  emoji: string;
  user: { id: string; username: string };
}

export interface Message {
  id: string;
  sequence?: number;
  clientMessageId?: string | null;
  content: string;
  senderId: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date | null;
  sender: {
    id: string;
    username: string;
    fullName: string | null;
    avatarUrl: string | null;
  };
  replyTo?: {
    id: string;
    content: string;
    sender: { username: string };
  } | null;
  reactions: Reaction[];
}

interface MessageBubbleProps {
  message: Message;
  isMe: boolean;
  isGroup: boolean;
  showAvatar: boolean;
  onReply: (message: Message) => void;
  onEdit: (message: Message) => void;
  onDelete: (message: Message) => void;
  onReact: (messageId: string, emoji: string) => void;
  onReport?: (message: Message) => void;
}

export function MessageBubble({
  message,
  isMe,
  isGroup,
  showAvatar,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onReport,
}: MessageBubbleProps) {
  const isDeleted = !!message.deletedAt;

  const reactionMap = message.reactions.reduce(
    (acc, reaction) => {
      acc[reaction.emoji] = (acc[reaction.emoji] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  return (
    <div
      className={cn(
        "group flex w-full gap-2",
        isMe ? "justify-end" : "justify-start",
      )}
    >
      {/* Avatar (Left) */}
      {!isMe && (
        <div className="h-8 w-8 flex-shrink-0 flex flex-col justify-end">
          {showAvatar ? (
            <SocialAvatar
              src={message.sender.avatarUrl}
              name={message.sender.fullName || message.sender.username}
              size="sm"
            />
          ) : (
            <div className="w-8" />
          )}
        </div>
      )}

      <div
        className={cn(
          "flex min-w-0 max-w-[calc(100%-2.5rem)] flex-col sm:max-w-[80%]",
          isMe ? "items-end" : "items-start",
        )}
      >
        {/* Sender Name (Group only) */}
        {!isMe && showAvatar && isGroup && (
          <span className="ml-1 mb-0.5 text-[10px] font-bold text-neutral-400">
            {message.sender.fullName || message.sender.username}
          </span>
        )}

        {/* Container for Bubble + Actions */}
        <div
          className={cn(
            "relative flex min-w-0 items-start gap-1",
            isMe ? "flex-row-reverse" : "flex-row",
          )}
        >
          {/* Message Content */}
          <div className="min-w-0 flex-1">
            {/* Reply Context */}
            {message.replyTo && (
              <div
                className={cn(
                  "mb-1 flex items-center gap-2 rounded-lg border-l-2 px-3 py-1 text-xs opacity-75 transition-all hover:opacity-100",
                  isMe
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200 mr-1"
                    : "border-neutral-200 bg-neutral-100/50 text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800/50 dark:text-neutral-400 ml-1",
                )}
              >
                <Reply className="h-3 w-3" />
                <span className="font-bold">
                  {message.replyTo.sender.username}
                </span>
                <span className="truncate max-w-[150px] italic">
                  {message.replyTo.content}
                </span>
              </div>
            )}

            <div
              className={cn(
                "relative whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-3 py-2 text-sm leading-5",
                isMe
                  ? "bg-emerald-600 text-white rounded-[1.25rem] rounded-tr-sm"
                  : "bg-white text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100 rounded-[1.25rem] rounded-tl-sm border border-neutral-100 dark:border-neutral-700",
                isDeleted &&
                  "italic opacity-80 bg-neutral-100 text-neutral-500 dark:bg-neutral-900 dark:text-neutral-500 border-none shadow-none",
              )}
            >
              {message.content}

              {/* Meta Info (Time + Edited + Read) */}
              <div
                className={cn(
                  "mt-1 flex items-center gap-1 text-[10px] opacity-70",
                  isMe
                    ? "justify-end text-emerald-100"
                    : "justify-start text-neutral-400",
                )}
              >
                <span>{format(new Date(message.createdAt), "h:mm a")}</span>
                {new Date(message.updatedAt).getTime() >
                  new Date(message.createdAt).getTime() &&
                  !isDeleted && <span>(edited)</span>}
              </div>
            </div>

            {/* Reactions */}
            {!isDeleted && Object.keys(reactionMap).length > 0 && (
              <div
                className={cn(
                  "mt-1 flex flex-wrap gap-1",
                  isMe ? "justify-end" : "justify-start",
                )}
              >
                {Object.entries(reactionMap).map(([emoji, count]) => {
                  // For now just show counts.
                  return (
                    <button
                      key={emoji}
                      onClick={() => onReact(message.id, emoji)}
                      className={cn(
                        "flex items-center gap-1 rounded-full border bg-white px-1.5 py-0.5 text-[10px] font-medium shadow-sm transition-colors dark:bg-neutral-800",
                        "border-neutral-200 hover:border-emerald-300 dark:border-neutral-700 dark:hover:border-emerald-700",
                      )}
                    >
                      <span>{emoji}</span>
                      <span className="text-neutral-500 dark:text-neutral-400">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Options share the message row and never reserve another line. */}
          {!isDeleted && (
            <details
              className="shrink-0 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 open:opacity-100"
              onKeyDown={event => {
                if (event.key === "Escape") {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector("summary")?.focus();
                }
              }}
              onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
              }}
            >
              <summary
                aria-label="Message options"
                className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <MoreHorizontal size={18} />
              </summary>
              <div className={cn("absolute top-0 z-20 flex gap-1 rounded-lg border border-neutral-200 bg-white p-1 shadow-md dark:border-neutral-700 dark:bg-neutral-900", isMe ? "right-0" : "left-0")}>
                <ActionsButton
                  onClick={() => onReact(message.id, "❤️")}
                  icon={<Smile className="h-4 w-4" />}
                  label="React"
                />
                <ActionsButton
                  onClick={() => onReply(message)}
                  icon={<Reply className="h-4 w-4" />}
                  label="Reply"
                />
                {isMe && (
                  <>
                    <ActionsButton
                      onClick={() => onEdit(message)}
                      icon={<Edit2 className="h-4 w-4" />}
                      label="Edit"
                    />
                    <ActionsButton
                      onClick={() => onDelete(message)}
                      icon={<Trash2 className="h-4 w-4 text-red-500" />}
                      label="Delete"
                    />
                  </>
                )}
                {!isMe && onReport && <ActionsButton onClick={() => onReport(message)} icon={<Flag className="h-4 w-4" />} label="Report" />}
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}

function ActionsButton({
  onClick,
  icon,
  label,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={event => {
        onClick();
        event.currentTarget.closest("details")?.removeAttribute("open");
      }}
      aria-label={label}
      title={label}
      className="flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
