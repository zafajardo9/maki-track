import { ArrowDown } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { type ChatMessage, groupMessages } from "@/lib/chat";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime } from "@/lib/format";
import type { OutgoingMessage } from "@/store/chat";
import { ChatAvatar } from "./chat-avatar";

const BOTTOM_TOLERANCE_PX = 48;

type MessageListProps = {
  label: string;
  messages: ChatMessage[];
  outbox: OutgoingMessage[];
  currentUserId: string;
  hasOlder: boolean;
  olderStatus: "idle" | "loading" | "failed";
  canRetry: boolean;
  empty: ReactNode;
  onLoadOlder: () => void;
  onRetry: (message: OutgoingMessage) => void;
  onDiscard: (requestId: string) => void;
  onAtBottomChange: (atBottom: boolean) => void;
};

export function MessageList({
  label,
  messages,
  outbox,
  currentUserId,
  hasOlder,
  olderStatus,
  canRetry,
  empty,
  onLoadOlder,
  onRetry,
  onDiscard,
  onAtBottomChange,
}: MessageListProps) {
  const { t } = useTranslation();
  const scrollerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const anchorRef = useRef<{ id: string; top: number } | null>(null);
  const lastSeenIdRef = useRef(messages.at(-1)?.id);
  const outboxSizeRef = useRef(outbox.length);
  const [atBottom, setAtBottom] = useState(true);
  const [hasNewBelow, setHasNewBelow] = useState(false);
  const [incoming, setIncoming] = useState<ChatMessage | null>(null);

  const updateAtBottom = useCallback(
    (next: boolean) => {
      atBottomRef.current = next;
      setAtBottom(next);
      if (next) setHasNewBelow(false);
      onAtBottomChange(next);
    },
    [onAtBottomChange],
  );

  const scrollToLatest = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    scroller.scrollTop = scroller.scrollHeight;
    updateAtBottom(true);
  }, [updateAtBottom]);

  // Follow new messages at the bottom. Anywhere else, hold the reading position
  // by correcting for whatever older history was inserted above it.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const topOf = (id: string) =>
      scroller.querySelector<HTMLElement>(`[data-message-id="${id}"]`)
        ?.offsetTop;
    const firstId = messages[0]?.id;
    const anchor = anchorRef.current;

    if (outbox.length > outboxSizeRef.current) {
      scrollToLatest();
    } else if (atBottomRef.current) {
      scroller.scrollTop = scroller.scrollHeight;
    } else if (anchor && anchor.id !== firstId) {
      const top = topOf(anchor.id);
      if (top !== undefined) scroller.scrollTop += top - anchor.top;
    }
    outboxSizeRef.current = outbox.length;
    anchorRef.current = firstId
      ? { id: firstId, top: topOf(firstId) ?? 0 }
      : null;
  }, [messages, outbox, scrollToLatest]);

  // Stay at the bottom when the keyboard opens or the text box grows.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(scroller);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const latest = messages.at(-1);
    const isNew = latest && latest.id !== lastSeenIdRef.current;
    lastSeenIdRef.current = latest?.id;
    if (!isNew || latest.senderId === currentUserId) return;
    setIncoming(latest);
    if (!atBottomRef.current) setHasNewBelow(true);
  }, [messages, currentUserId]);

  const rows = groupMessages(messages);
  // A send can show up in the history before its own response returns.
  const stored = new Set(messages.map((message) => message.requestId));
  const pending = outbox.filter((item) => !stored.has(item.requestId));
  const isEmpty = rows.length === 0 && pending.length === 0;

  return (
    <div className="relative min-h-0 flex-1">
      <section
        ref={scrollerRef}
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need to scroll the history
        tabIndex={0}
        onScroll={(event) => {
          const el = event.currentTarget;
          const next =
            el.scrollHeight - el.scrollTop - el.clientHeight <=
            BOTTOM_TOLERANCE_PX;
          if (next !== atBottomRef.current) updateAtBottom(next);
        }}
        className="relative h-full overflow-y-auto overscroll-contain outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <div
          ref={contentRef}
          className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-end px-4 py-4"
        >
          {isEmpty ? (
            <div className="flex flex-1 items-center justify-center text-center text-sm text-muted-foreground">
              {empty}
            </div>
          ) : null}

          {hasOlder ? (
            <div className="flex flex-col items-center gap-1 pb-3">
              {olderStatus === "failed" ? (
                <p role="alert" className="text-xs text-destructive-foreground">
                  {t("chat:conversation.loadOlderError")}
                </p>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                disabled={olderStatus === "loading"}
                onClick={onLoadOlder}
              >
                {olderStatus === "loading"
                  ? t("chat:conversation.loadingOlder")
                  : t("chat:conversation.loadOlder")}
              </Button>
            </div>
          ) : null}

          <ol>
            {rows.map(({ message, startsDay, startsGroup }) => (
              <li key={message.id}>
                {startsDay ? (
                  <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
                    <span
                      aria-hidden="true"
                      className="h-px flex-1 bg-border"
                    />
                    <time dateTime={message.createdAt}>
                      {formatDate(message.createdAt, { dateStyle: "full" })}
                    </time>
                    <span
                      aria-hidden="true"
                      className="h-px flex-1 bg-border"
                    />
                  </div>
                ) : null}
                <div
                  className={cn(
                    "flex gap-3",
                    startsGroup && !startsDay ? "mt-3" : "mt-0.5",
                  )}
                >
                  <div className="w-8 shrink-0">
                    {startsGroup ? (
                      <ChatAvatar
                        name={message.senderName}
                        image={message.senderImage}
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className={
                        startsGroup ? "flex items-baseline gap-2" : "sr-only"
                      }
                    >
                      <span className="truncate text-sm font-medium">
                        {message.senderName}
                      </span>
                      <time
                        dateTime={message.createdAt}
                        title={formatDateTime(message.createdAt)}
                        className="shrink-0 text-xs text-muted-foreground"
                      >
                        {formatDate(message.createdAt, { timeStyle: "short" })}
                      </time>
                    </div>
                    {/* The scroll anchor is the text alone: the date and sender
                        above it can fold away once older messages load. */}
                    <MessageText messageId={message.id}>
                      {message.body}
                    </MessageText>
                  </div>
                </div>
              </li>
            ))}
            {pending.map((item) => (
              <li key={item.requestId} className="mt-2 flex gap-3">
                <div className="w-8 shrink-0" />
                <div className="min-w-0 flex-1">
                  <MessageText
                    className={
                      item.status === "sending" ? "opacity-60" : undefined
                    }
                  >
                    {item.body}
                  </MessageText>
                  {item.status === "sending" ? (
                    <p className="text-xs text-muted-foreground">
                      {t("chat:composer.sending")}
                    </p>
                  ) : (
                    <div className="mt-1 flex items-center gap-2">
                      <p
                        role="alert"
                        className="text-xs font-medium text-destructive-foreground"
                      >
                        {t("chat:composer.failed")}
                      </p>
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={!canRetry}
                        onClick={() => onRetry(item)}
                      >
                        {t("chat:composer.retry")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => onDiscard(item.requestId)}
                      >
                        {t("chat:composer.discard")}
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {atBottom ? null : (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <Button
            size="sm"
            variant={hasNewBelow ? "default" : "outline"}
            className="pointer-events-auto shadow-md"
            onClick={scrollToLatest}
          >
            <ArrowDown aria-hidden="true" className="size-4" />
            {hasNewBelow
              ? t("chat:conversation.jumpToNew")
              : t("chat:conversation.jumpToLatest")}
          </Button>
        </div>
      )}

      <div aria-live="polite" className="sr-only">
        {/* Keyed so that two messages from one person are both announced. */}
        {incoming ? (
          <p key={incoming.id}>
            {t("chat:conversation.incoming", { name: incoming.senderName })}
          </p>
        ) : null}
      </div>
    </div>
  );
}

// Rendered as text, never as HTML or Markdown. Links stay plain on purpose so
// that no preview can reveal a task or project the reader has no access to.
function MessageText({
  messageId,
  children,
  className,
}: {
  messageId?: string;
  children: string;
  className?: string;
}) {
  return (
    <p
      data-message-id={messageId}
      className={cn(
        "whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]",
        className,
      )}
    >
      {children}
    </p>
  );
}
