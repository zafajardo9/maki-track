import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/** Shown instead of falling back to the shared room behind the user's back. */
export function ChatUnavailable({
  onBack,
  onOpenShared,
}: {
  onBack: () => void;
  onOpenShared: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <h1 className="text-sm font-semibold">
        {t("chat:conversation.unavailableTitle")}
      </h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        {t("chat:conversation.unavailableDescription")}
      </p>
      <div className="mt-2 flex gap-2">
        <Button variant="outline" className="md:hidden" onClick={onBack}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t("chat:conversation.back")}
        </Button>
        <Button variant="outline" onClick={onOpenShared}>
          {t("chat:conversation.openShared")}
        </Button>
      </div>
    </div>
  );
}
