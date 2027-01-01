import { SendHorizontal } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CHAT_MESSAGE_MAX_LENGTH } from "@/lib/chat";

// Only one conversation is ever open, so the ID is unique on the page.
export const CHAT_COMPOSER_ID = "chat-composer";
const REMAINING_NOTICE = 200;

// Touch keyboards have no practical Shift+Enter, so Enter stays a line break.
export function usesTouchKeyboard() {
  return window.matchMedia("(pointer: coarse)").matches;
}

type MessageComposerProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSend: (body: string) => void;
};

export function MessageComposer({
  label,
  value,
  onChange,
  onSend,
}: MessageComposerProps) {
  const { t } = useTranslation();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const body = value.trim();
  const remaining = CHAT_MESSAGE_MAX_LENGTH - body.length;
  const canSend = body.length > 0 && remaining >= 0;

  // Opening a conversation is a request to write in it, except on touch, where
  // focus would cover the history with the keyboard.
  useEffect(() => {
    if (!usesTouchKeyboard()) textareaRef.current?.focus();
  }, []);

  const send = () => {
    if (!canSend) return;
    onSend(body);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    // Enter also confirms input composition. Safari reports that with keyCode
    // 229 after isComposing has already been cleared.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (usesTouchKeyboard()) return;
    event.preventDefault();
    send();
  };

  return (
    <form
      className="shrink-0 border-t border-border bg-background px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className="mx-auto w-full max-w-3xl">
        <label
          htmlFor={CHAT_COMPOSER_ID}
          className="mb-1.5 block truncate text-xs font-medium text-muted-foreground"
        >
          {label}
        </label>
        <div className="flex items-end gap-2">
          <Textarea
            id={CHAT_COMPOSER_ID}
            ref={textareaRef}
            rows={1}
            value={value}
            aria-describedby={`${CHAT_COMPOSER_ID}-help`}
            aria-invalid={remaining < 0 || undefined}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            className="[&_textarea]:max-h-40 [&_textarea]:min-h-9 [&_textarea]:resize-none"
          />
          <Button type="submit" disabled={!canSend}>
            <SendHorizontal aria-hidden="true" className="size-4" />
            {t("chat:composer.send")}
          </Button>
        </div>
        <div
          id={`${CHAT_COMPOSER_ID}-help`}
          className="mt-1 text-xs text-muted-foreground"
        >
          {remaining < 0 ? (
            <p role="alert" className="text-destructive-foreground">
              {t("chat:composer.tooLong", {
                value: -remaining,
                limit: CHAT_MESSAGE_MAX_LENGTH,
              })}
            </p>
          ) : remaining <= REMAINING_NOTICE ? (
            <p>{t("chat:composer.remaining", { value: remaining })}</p>
          ) : (
            <p className="pointer-coarse:hidden">{t("chat:composer.hint")}</p>
          )}
        </div>
      </div>
    </form>
  );
}
