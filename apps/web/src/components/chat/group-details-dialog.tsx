import { X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { useChatGroupActions } from "@/hooks/mutations/chat/use-chat-group";
import {
  CHAT_GROUP_NAME_MAX_LENGTH,
  type ChatConversation,
  type ChatPerson,
} from "@/lib/chat";
import { ChatAvatar } from "./chat-avatar";
import { CoworkerPicker } from "./coworker-picker";

type GroupDetailsDialogProps = {
  group: ChatConversation;
  userId: string;
  open: boolean;
  onClose: () => void;
  onLeft: () => void;
};

export function GroupDetailsDialog({
  group,
  userId,
  open,
  onClose,
  onLeft,
}: GroupDetailsDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("chat:group.details")}</DialogTitle>
          <DialogDescription>{t("chat:group.description")}</DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-6">
          {/* Mounted with the popup, so each opening starts from the saved name. */}
          <GroupDetails group={group} userId={userId} onLeft={onLeft} />
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function GroupDetails({
  group,
  userId,
  onLeft,
}: Pick<GroupDetailsDialogProps, "group" | "userId" | "onLeft">) {
  const { t } = useTranslation();
  const { rename, addMembers, removeMember } = useChatGroupActions(group);
  const [name, setName] = useState(group.name ?? "");
  const [newIds, setNewIds] = useState<string[]>([]);
  const [removing, setRemoving] = useState<ChatPerson | null>(null);

  const canRename =
    name.trim() !== "" && name.trim() !== group.name && !rename.isPending;
  const submitName = (event: FormEvent) => {
    event.preventDefault();
    if (canRename) rename.mutate(name.trim());
  };

  const isLeaving = removing?.id === userId;
  const isLast = group.members.length === 1;
  const confirmRemoval = () => {
    if (!removing) return;
    // A promise, not a mutate callback: losing access can unmount this first.
    removeMember.mutateAsync(removing.id).then(
      () => isLeaving && onLeft(),
      () => {}, // The hook reports the failure.
    );
    setRemoving(null);
  };

  return (
    <>
      <form onSubmit={submitName} className="flex gap-2">
        <Input
          value={name}
          maxLength={CHAT_GROUP_NAME_MAX_LENGTH}
          aria-label={t("chat:group.name")}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" variant="outline" disabled={!canRename}>
          {t("chat:group.rename")}
        </Button>
      </form>

      <section>
        <h3 className="text-xs font-medium text-muted-foreground">
          {t("chat:group.people")}
        </h3>
        <ul className="mt-1">
          {group.members.map((member) => (
            <li
              key={member.id}
              className="flex items-center gap-3 py-1.5 text-sm"
            >
              <ChatAvatar name={member.name} image={member.image} />
              <span className="min-w-0 flex-1 truncate">{member.name}</span>
              {member.id === userId ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={removeMember.isPending}
                  onClick={() => setRemoving(member)}
                >
                  {t("chat:group.leave")}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={removeMember.isPending}
                  aria-label={t("chat:group.removePerson", {
                    name: member.name,
                  })}
                  title={t("chat:group.removePerson", { name: member.name })}
                  onClick={() => setRemoving(member)}
                >
                  <X className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h3 className="text-xs font-medium text-muted-foreground">
          {t("chat:group.addPeople")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("chat:group.addPeopleHint")}
        </p>
        <CoworkerPicker
          workspaceId={group.workspaceId}
          excludeIds={group.members.map((member) => member.id)}
          selected={newIds}
          onChange={setNewIds}
        />
        {newIds.length > 0 ? (
          <Button
            size="sm"
            disabled={addMembers.isPending}
            onClick={() =>
              addMembers.mutate(newIds, { onSuccess: () => setNewIds([]) })
            }
          >
            {t("chat:group.add")}
          </Button>
        ) : null}
      </section>

      <AlertDialog
        open={removing !== null}
        onOpenChange={(next) => !next && setRemoving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isLeaving
                ? t("chat:group.leaveTitle")
                : t("chat:group.removeTitle", { name: removing?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isLeaving && isLast
                ? t("chat:group.leaveLastDescription")
                : isLeaving
                  ? t("chat:group.leaveDescription")
                  : t("chat:group.removeDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" size="sm" />}>
              {t("common:actions.cancel")}
            </AlertDialogClose>
            <Button variant="destructive" size="sm" onClick={confirmRemoval}>
              {isLeaving ? t("chat:group.leave") : t("chat:group.remove")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
