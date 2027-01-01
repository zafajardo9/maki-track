import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import useWorkspaceCoworkers from "@/hooks/queries/workspace/use-workspace-coworkers";
import { ChatAvatar } from "./chat-avatar";

/** Searchable checklist of coworkers. Choices survive a change of search. */
export function CoworkerPicker({
  workspaceId,
  excludeIds = [],
  selected,
  onChange,
}: {
  workspaceId: string;
  excludeIds?: string[];
  selected: string[];
  onChange: (userIds: string[]) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const coworkers = useWorkspaceCoworkers(workspaceId, true);

  if (coworkers.isError) {
    return (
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
    );
  }
  if (!coworkers.data) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {t("common:empty.loading")}
      </p>
    );
  }

  const available = coworkers.data.filter(({ id }) => !excludeIds.includes(id));
  if (available.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {coworkers.data.length === 0
          ? t("chat:newMessage.noCoworkers")
          : t("chat:group.everyoneAdded")}
      </p>
    );
  }

  const term = search.trim().toLocaleLowerCase();
  const matches = available.filter(
    (coworker) =>
      coworker.name.toLocaleLowerCase().includes(term) ||
      coworker.email.toLocaleLowerCase().includes(term),
  );

  return (
    <div className="space-y-2">
      <Input
        type="search"
        value={search}
        aria-label={t("chat:newMessage.search")}
        placeholder={t("chat:newMessage.search")}
        onChange={(event) => setSearch(event.target.value)}
        // Enter in the search box must not submit the surrounding form.
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
      />
      {matches.length > 0 ? (
        <ul className="max-h-56 overflow-y-auto">
          {matches.map((coworker) => (
            <li key={coworker.id}>
              {/* biome-ignore lint/a11y/noLabelWithoutControl: Checkbox renders the input */}
              <label className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-accent/60">
                <Checkbox
                  checked={selected.includes(coworker.id)}
                  onCheckedChange={(checked) =>
                    onChange(
                      checked
                        ? [...selected, coworker.id]
                        : selected.filter((id) => id !== coworker.id),
                    )
                  }
                />
                <ChatAvatar name={coworker.name} image={coworker.image} />
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {coworker.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {coworker.email}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("chat:newMessage.noMatches")}
        </p>
      )}
    </div>
  );
}
