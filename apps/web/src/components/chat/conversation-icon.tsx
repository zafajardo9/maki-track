import { Building2, Users } from "lucide-react";
import icons from "@/constants/project-icons";
import type { ChatConversation } from "@/lib/chat";
import { cn } from "@/lib/cn";
import { ChatAvatar } from "./chat-avatar";

// Color and shape both differ, so color is never the only cue.
const kindStyles = {
  shared: "rounded-full bg-primary text-primary-foreground",
  project: "rounded-md bg-info/15 text-info-foreground",
  group: "rounded-full bg-success/15 text-success-foreground",
  direct: "rounded-full bg-muted text-muted-foreground",
};

/** Decorative: the conversation's name is always shown next to it. */
export function ConversationIcon({
  conversation,
  className,
}: {
  conversation: ChatConversation;
  className?: string;
}) {
  const { kind, peer, project } = conversation;
  if (peer) {
    return (
      <ChatAvatar name={peer.name} image={peer.image} className={className} />
    );
  }

  const Icon =
    kind === "project"
      ? (icons[project?.icon as keyof typeof icons] ?? icons.Layout)
      : kind === "group"
        ? Users
        : Building2;
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center",
        kindStyles[kind],
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-1/2" />
    </span>
  );
}
