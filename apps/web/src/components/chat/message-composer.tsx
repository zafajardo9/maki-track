import type { Editor } from "@tiptap/core";
import {
  ALargeSmall,
  Maximize2,
  Minimize2,
  Paperclip,
  SendHorizontal,
} from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import CommentEditor from "@/components/activity/comment-editor";
import { Button } from "@/components/ui/button";
import { CHAT_MESSAGE_MAX_LENGTH } from "@/lib/chat";
import { cn } from "@/lib/cn";
import type { UploadedAsset } from "@/lib/upload-task-image";
import { useUserPreferencesStore } from "@/store/user-preferences";
import { ComposerToolbar } from "./composer-toolbar";
import { EmojiPicker } from "./emoji-picker";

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
  const [editor, setEditor] = useState<Editor | null>(null);
  // Room for a longer message, where Enter starts a line instead of sending.
  const [isExpanded, setIsExpanded] = useState(false);
  const showFormatting = useUserPreferencesStore(
    (state) => state.showChatFormatting,
  );
  const setShowFormatting = useUserPreferencesStore(
    (state) => state.setShowChatFormatting,
  );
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
    setIsExpanded(false);
    document.getElementById(CHAT_COMPOSER_ID)?.focus();
  };

  return (
    <form
      className="shrink-0 border-t border-border bg-background px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        // The editor's link and embed dialogs are forms of their own. React
        // passes their submit up here, where it must not send the message.
        if (event.target === event.currentTarget) send();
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
          {showFormatting && editor ? (
            <ComposerToolbar editor={editor} />
          ) : null}
          <CommentEditor
            value={value}
            onChange={onChange}
            placeholder={t("chat:composer.placeholder")}
            // Opening a conversation is a request to write in it, except on
            // touch, where focus would cover the history with the keyboard.
            autoFocus={!isTouch}
            // Touch keyboards have no Shift+Enter, so Enter stays a line break.
            submitOnEnter={!isTouch && !isExpanded}
            onSubmitShortcut={send}
            uploadFile={onUpload}
            onUploadingChange={setIsUploading}
            onAttachActionChange={handleAttachChange}
            onEditorChange={setEditor}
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
            className={cn(
              isExpanded
                ? "[&_.ProseMirror]:h-[45vh]! [&_.ProseMirror]:max-h-none!"
                : "[&_.ProseMirror]:max-h-[min(40vh,18rem)]! [&_.ProseMirror]:min-h-9!",
              // Keep in step with HEADING_CLASSES in message-body.tsx.
              "[&_h1]:text-xl [&_h1]:font-bold [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:text-base [&_h3]:font-semibold",
              "[&_.ProseMirror]:px-3! [&_.ProseMirror]:py-2! [&_img.maki-editor-image]:my-1! [&_img.maki-editor-image]:max-h-32!",
            )}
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
            <EmojiPicker
              disabled={!editor}
              onPick={(emoji) =>
                editor?.chain().focus().insertContent(emoji).run()
              }
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("chat:composer.formatting")}
              aria-pressed={showFormatting}
              title={t("chat:composer.formatting")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setShowFormatting(!showFormatting)}
            >
              <ALargeSmall aria-hidden="true" className="size-4" />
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
                <p className="truncate pointer-coarse:hidden">
                  {isExpanded
                    ? t("chat:composer.expandedHint")
                    : t("chat:composer.hint")}
                </p>
              )}
            </div>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-pressed={isExpanded}
              aria-label={t("chat:composer.expand")}
              title={t("chat:composer.expand")}
              onClick={() => {
                setIsExpanded(!isExpanded);
                editor?.commands.focus();
              }}
            >
              {isExpanded ? (
                <Minimize2 aria-hidden="true" className="size-4" />
              ) : (
                <Maximize2 aria-hidden="true" className="size-4" />
              )}
            </Button>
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
