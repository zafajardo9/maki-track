import type { JSONContent } from "@tiptap/core";
import { Table } from "@tiptap/extension-table";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { TableRow } from "@tiptap/extension-table-row";
import TaskList from "@tiptap/extension-task-list";
import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { AttachmentCard } from "@/components/task/extensions/attachment-card";
import { EmbedBlock } from "@/components/task/extensions/embed-block";
import { MakiImage } from "@/components/task/extensions/maki-image";
import { MakiIssueLink } from "@/components/task/extensions/maki-issue-link";
import { MakiMention } from "@/components/task/extensions/maki-mention";
import { TaskItemWithCheckbox } from "@/components/task/extensions/task-item-with-checkbox";

let manager: MarkdownManager | null = null;

/** Parses a message with the same grammar the message editor writes. */
export function parseChatMarkdown(body: string): JSONContent {
  manager ??= new MarkdownManager({
    markedOptions: { breaks: true, gfm: true },
    extensions: [
      StarterKit,
      EmbedBlock,
      AttachmentCard,
      MakiIssueLink,
      MakiMention,
      TaskList,
      MakiImage,
      TaskItemWithCheckbox.configure({ nested: true }),
      Table,
      TableRow,
      TableHeader,
      TableCell,
    ],
  });
  return manager.parse(body);
}
