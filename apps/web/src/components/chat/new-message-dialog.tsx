import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import useMessageCoworker from "@/hooks/mutations/chat/use-message-coworker";
import useWorkspaceCoworkers from "@/hooks/queries/workspace/use-workspace-coworkers";
import { ChatAvatar } from "./chat-avatar";
import { CHAT_COMPOSER_ID, usesTouchKeyboard } from "./message-composer";

export function NewMessageDialog({
  workspaceId,
  open,
  onClose,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const hasChosenRef = useRef(false);
  const coworkers = useWorkspaceCoworkers(workspaceId, open);
  const { mutate, isPending } = useMessageCoworker(workspaceId);

  const term = search.trim().toLocaleLowerCase();
  const matches = (coworkers.data ?? []).filter(
    (coworker) =>
      coworker.name.toLocaleLowerCase().includes(term) ||
      coworker.email.toLocaleLowerCase().includes(term),
  );

  const close = () => {
    setSearch("");
    onClose();
  };
  const choose = (userId: string) => {
    if (isPending) return;
    mutate(userId, {
      onSuccess: () => {
        hasChosenRef.current = true;
        close();
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogPopup
        className="max-w-md"
        // After choosing, move on to writing. Otherwise return to the button
        // that opened this dialog.
        finalFocus={() => {
          const hasChosen = hasChosenRef.current;
          hasChosenRef.current = false;
          if (!hasChosen) return true;
          return usesTouchKeyboard()
            ? false
            : document.getElementById(CHAT_COMPOSER_ID);
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("chat:newMessage.title")}</DialogTitle>
          <DialogDescription>
            {t("chat:newMessage.description")}
          </DialogDescription>
          <Input
            autoFocus
            type="search"
            value={search}
            aria-label={t("chat:newMessage.search")}
            placeholder={t("chat:newMessage.search")}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              const first = matches[0];
              if (
                event.key === "Enter" &&
                !event.nativeEvent.isComposing &&
                term &&
                first
              ) {
                event.preventDefault();
                choose(first.id);
              }
            }}
          />
        </DialogHeader>
        <DialogPanel className="min-h-40">
          {coworkers.isError ? (
            <div className="flex flex-col items-start gap-2 text-sm">
              <p role="alert">{t("chat:newMessage.loadError")}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void coworkers.refetch()}
              >
                {t("chat:conversation.tryAgain")}
              </Button>
            </div>
          ) : coworkers.data ? (
            matches.length > 0 ? (
              <ul>
                {matches.map((coworker) => (
                  <li key={coworker.id}>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => choose(coworker.id)}
                      className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                    >
                      <ChatAvatar name={coworker.name} image={coworker.image} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {coworker.name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {coworker.email}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {coworkers.data.length === 0
                  ? t("chat:newMessage.noCoworkers")
                  : t("chat:newMessage.noMatches")}
              </p>
            )
          ) : (
            <p className="text-sm text-muted-foreground" role="status">
              {t("common:empty.loading")}
            </p>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
