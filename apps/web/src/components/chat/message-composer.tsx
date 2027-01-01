import { Paperclip, SendHorizontal } from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import CommentEditor from "@/components/activity/comment-editor";
import { Button } from "@/components/ui/button";
import { CHAT_MESSAGE_MAX_LENGTH } from "@/lib/chat";
import { cn } from "@/lib/cn";
import type { UploadedAsset } from "@/lib/upload-task-image";

// Only one conversation is ever open, so the ID is unique on the page.
export const CHAT_COMPOSER_ID = "chat-composer";
const REMAINING_NOTICE = 200;

export function usesTouchKeyboard() {
  return window.matchMedia("(pointer: coarse)").matches;
}

type MessageComposerProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSend: (body: string) => void;
  onUpload: (file: File) => Promise<UploadedAsset>;
};

export function MessageComposer({
  label,
  value,
  onChange,
  onSend,
  onUpload,
}: MessageComposerProps) {
  const { t } = useTranslation();
  const [attach, setAttach] = useState<(() => void) | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const isTouch = usesTouchKeyboard();
  const body = value.trim();
  const remaining = CHAT_MESSAGE_MAX_LENGTH - body.length;
  const canSend = body.length > 0 && remaining >= 0 && !isUploading;

  const handleAttachChange = useCallback(
    (next: (() => void) | null) => setAttach(() => next),
    [],
  );

  const send = () => {
    if (!canSend) return;
    onSend(body);
    document.getElementById(CHAT_COMPOSER_ID)?.focus();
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
        <p
          id={`${CHAT_COMPOSER_ID}-label`}
          className="mb-1.5 truncate text-xs font-medium text-muted-foreground"
        >
          {label}
        </p>
        <div
          className={cn(
            "rounded-lg border border-input bg-background transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/24",
            remaining < 0 && "border-destructive",
          )}
        >
          <CommentEditor
            value={value}
            onChange={onChange}
            placeholder={t("chat:composer.placeholder")}
            // Opening a conversation is a request to write in it, except on
            // touch, where focus would cover the history with the keyboard.
            autoFocus={!isTouch}
            // Touch keyboards have no Shift+Enter, so Enter stays a line break.
            submitOnEnter={!isTouch}
            onSubmitShortcut={send}
            uploadFile={onUpload}
            onUploadingChange={setIsUploading}
            onAttachActionChange={handleAttachChange}
            showQuickAttachButton={false}
            // Nobody is notified of a mention in chat, so none are offered.
            mentions={false}
            menuSide="above"
            contentAttributes={{
              id: CHAT_COMPOSER_ID,
              "aria-multiline": "true",
              "aria-labelledby": `${CHAT_COMPOSER_ID}-label`,
              "aria-describedby": `${CHAT_COMPOSER_ID}-help`,
            }}
            className="[&_.ProseMirror]:max-h-[min(40vh,18rem)]! [&_.ProseMirror]:min-h-9! [&_.ProseMirror]:px-3! [&_.ProseMirror]:py-2! [&_img.maki-editor-image]:my-1! [&_img.maki-editor-image]:max-h-32!"
          />
          <div className="flex items-center gap-2 px-2 pb-2">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              disabled={!attach}
              aria-label={t("chat:composer.attach")}
              title={t("chat:composer.attach")}
              onClick={() => attach?.()}
            >
              <Paperclip aria-hidden="true" className="size-4" />
            </Button>
            <div
              id={`${CHAT_COMPOSER_ID}-help`}
              className="min-w-0 flex-1 text-xs text-muted-foreground"
            >
              {remaining < 0 ? (
                <p role="alert" className="text-destructive-foreground">
                  {t("chat:composer.tooLong", {
                    value: -remaining,
                    limit: CHAT_MESSAGE_MAX_LENGTH,
                  })}
                </p>
              ) : isUploading ? (
                <p role="status">{t("chat:composer.uploading")}</p>
              ) : remaining <= REMAINING_NOTICE ? (
                <p>{t("chat:composer.remaining", { value: remaining })}</p>
              ) : (
                <p className="pointer-coarse:hidden">
                  {t("chat:composer.hint")}
                </p>
              )}
            </div>
            <Button type="submit" size="sm" disabled={!canSend}>
              <SendHorizontal aria-hidden="true" className="size-4" />
              {t("chat:composer.send")}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}
