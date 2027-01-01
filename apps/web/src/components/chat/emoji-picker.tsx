import { Smile } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

// A short list for quick replies. The system's own picker covers the rest.
const EMOJI =
  "👍 👎 👌 🙏 👏 🙌 💪 👋 😀 😄 😂 🙂 😉 😊 😍 😎 🤔 😅 😬 😢 😭 😡 😴 🤯 ❤️ 🔥 🎉 ✨ 🚀 ⭐ 💯 💡 ✅ ❌ ⚠️ ❓ 👀 📌 📅 ☕".split(
    " ",
  );

export function EmojiPicker({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (emoji: string) => void;
}) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={disabled}
            aria-label={t("chat:composer.emoji")}
            title={t("chat:composer.emoji")}
          />
        }
      >
        <Smile aria-hidden="true" className="size-4" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        aria-label={t("chat:composer.emoji")}
      >
        <div className="grid grid-cols-8 gap-0.5">
          {EMOJI.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="flex size-8 items-center justify-center rounded-md text-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                setIsOpen(false);
                onPick(emoji);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
