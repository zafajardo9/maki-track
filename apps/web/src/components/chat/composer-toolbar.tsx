import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import {
  Bold,
  Code,
  Heading,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  type LucideIcon,
  SquareCode,
  Strikethrough,
  TextQuote,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useEditorLinkDialog } from "@/hooks/use-editor-link-dialog";
import { cn } from "@/lib/cn";

const INACTIVE = {
  bold: false,
  italic: false,
  strike: false,
  heading: false,
  bulletList: false,
  orderedList: false,
  taskList: false,
  blockquote: false,
  code: false,
  codeBlock: false,
  link: false,
};
type Format = keyof typeof INACTIVE;

/** Visible formatting controls. Each one is also a Markdown shortcut. */
export function ComposerToolbar({ editor }: { editor: Editor }) {
  const { t } = useTranslation();
  const { openLinkDialog, linkDialog } = useEditorLinkDialog(editor, true);
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const state = { ...INACTIVE };
      for (const format of Object.keys(state) as Format[]) {
        state[format] = current.isActive(format);
      }
      return state;
    },
  });

  const chain = () => editor.chain().focus();
  const groups: {
    format: Format;
    label: string;
    icon: LucideIcon;
    run: () => void;
  }[][] = [
    [
      {
        format: "bold",
        label: t("chat:format.bold"),
        icon: Bold,
        run: () => chain().toggleBold().run(),
      },
      {
        format: "italic",
        label: t("chat:format.italic"),
        icon: Italic,
        run: () => chain().toggleItalic().run(),
      },
      {
        format: "strike",
        label: t("chat:format.strike"),
        icon: Strikethrough,
        run: () => chain().toggleStrike().run(),
      },
      {
        format: "link",
        label: t("chat:format.link"),
        icon: Link2,
        run: () => openLinkDialog(),
      },
    ],
    [
      {
        format: "heading",
        label: t("chat:format.heading"),
        icon: Heading,
        run: () => chain().toggleHeading({ level: 2 }).run(),
      },
      {
        format: "bulletList",
        label: t("chat:format.bulletList"),
        icon: List,
        run: () => chain().toggleBulletList().run(),
      },
      {
        format: "orderedList",
        label: t("chat:format.orderedList"),
        icon: ListOrdered,
        run: () => chain().toggleOrderedList().run(),
      },
      {
        format: "taskList",
        label: t("chat:format.taskList"),
        icon: ListTodo,
        run: () => chain().toggleTaskList().run(),
      },
      {
        format: "blockquote",
        label: t("chat:format.quote"),
        icon: TextQuote,
        run: () => chain().toggleBlockquote().run(),
      },
    ],
    [
      {
        format: "code",
        label: t("chat:format.code"),
        icon: Code,
        run: () => chain().toggleCode().run(),
      },
      {
        format: "codeBlock",
        label: t("chat:format.codeBlock"),
        icon: SquareCode,
        run: () => chain().toggleCodeBlock().run(),
      },
    ],
  ];

  return (
    <div
      role="toolbar"
      aria-label={t("chat:format.label")}
      className="flex items-center gap-0.5 overflow-x-auto border-b border-border px-2 py-1"
    >
      {groups.map((group, index) => (
        <div
          key={group[0]?.format}
          className={cn(
            "flex shrink-0 items-center gap-0.5",
            index > 0 && "ms-1 border-s border-border ps-1.5",
          )}
        >
          {group.map(({ format, label, icon: Icon, run }) => (
            <Button
              key={format}
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={label}
              aria-pressed={active[format]}
              title={label}
              className={cn(
                "text-muted-foreground",
                active[format] && "bg-accent text-foreground",
              )}
              // Keeps the selection, and the keyboard open on touch.
              onMouseDown={(event) => event.preventDefault()}
              onClick={run}
            >
              <Icon aria-hidden="true" className="size-4" />
            </Button>
          ))}
        </div>
      ))}
      {linkDialog}
    </div>
  );
}
