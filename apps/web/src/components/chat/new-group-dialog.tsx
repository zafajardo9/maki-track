import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useCreateChatGroup } from "@/hooks/mutations/chat/use-chat-group";
import { CHAT_GROUP_NAME_MAX_LENGTH } from "@/lib/chat";
import { CoworkerPicker } from "./coworker-picker";

export function NewGroupDialog({
  workspaceId,
  open,
  onClose,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [userIds, setUserIds] = useState<string[]>([]);
  const { mutate, isPending } = useCreateChatGroup(workspaceId);
  const canCreate = name.trim() !== "" && userIds.length > 0 && !isPending;

  const close = () => {
    setName("");
    setUserIds([]);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canCreate) mutate({ name: name.trim(), userIds }, { onSuccess: close });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogPopup className="max-w-md">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{t("chat:newGroup.title")}</DialogTitle>
            <DialogDescription>
              {t("chat:newGroup.description")}
            </DialogDescription>
            <Input
              autoFocus
              value={name}
              maxLength={CHAT_GROUP_NAME_MAX_LENGTH}
              aria-label={t("chat:group.name")}
              placeholder={t("chat:group.name")}
              onChange={(event) => setName(event.target.value)}
            />
          </DialogHeader>
          <DialogPanel className="min-h-40">
            <CoworkerPicker
              workspaceId={workspaceId}
              selected={userIds}
              onChange={setUserIds}
            />
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {t("common:actions.cancel")}
            </Button>
            <Button type="submit" disabled={!canCreate}>
              {t("chat:newGroup.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
