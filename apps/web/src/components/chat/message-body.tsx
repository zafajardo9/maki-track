import { resolveApiBaseUrl } from "@maki/libs";
import type { JSONContent } from "@tiptap/core";
import { createElement, memo, type ReactNode, useMemo } from "react";
import { AttachmentCardLink } from "@/components/task/extensions/attachment-card";
import { getEmbedSource } from "@/components/task/extensions/embed-block";
import { isValidUrl } from "@/components/task/extensions/url-safety";
import { Checkbox } from "@/components/ui/checkbox";
import { parseChatMarkdown } from "@/lib/chat-markdown";
import { cn } from "@/lib/cn";

const STORED_FILE_PATH =
  /\/api(\/(?:asset|chat\/[a-z0-9_-]+\/files)\/[a-z0-9]+)$/i;

// Only images stored by this installation load by themselves. Any other image
// stays a link, so that a sender cannot track who opens a message.
function storedFileUrl(url: string) {
  const path = STORED_FILE_PATH.exec(url)?.[1];
  return path
    ? `${resolveApiBaseUrl(import.meta.env.VITE_API_URL)}${path}`
    : null;
}

function ExternalLink({ url, children }: { url: string; children: ReactNode }) {
  if (!isValidUrl(url) && !url.startsWith("mailto:")) return children;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  );
}

const MARK_TAGS: Record<string, string> = {
  bold: "strong",
  italic: "em",
  strike: "s",
  underline: "u",
  code: "code",
};

// Keep in step with the editor's headings in message-composer.tsx.
const HEADING_CLASSES: Record<number, string> = {
  1: "text-xl font-bold",
  2: "text-lg font-semibold",
  3: "text-base font-semibold",
};

const BLOCK_TAGS: Record<string, string> = {
  paragraph: "p",
  bulletList: "ul",
  orderedList: "ol",
  listItem: "li",
  blockquote: "blockquote",
  tableRow: "tr",
  tableHeader: "th",
  tableCell: "td",
};

function MarkedText({
  text,
  marks,
}: {
  text: string;
  marks: NonNullable<JSONContent["marks"]>;
}): ReactNode {
  const [mark, ...rest] = marks;
  if (!mark) return text;
  const content = <MarkedText text={text} marks={rest} />;
  if (mark.type === "link") {
    return (
      <ExternalLink url={String(mark.attrs?.href ?? "")}>
        {content}
      </ExternalLink>
    );
  }
  const tag = MARK_TAGS[mark.type];
  return tag ? createElement(tag, null, content) : content;
}

function renderNodes(nodes: JSONContent[] | undefined): ReactNode {
  // The content of a message never changes, so positions are stable keys.
  return nodes?.map((node, index) => <Node key={String(index)} node={node} />);
}

function Node({ node }: { node: JSONContent }): ReactNode {
  const attrs = node.attrs ?? {};
  const text = (name: string) => String(attrs[name] ?? "");
  const children = renderNodes(node.content);

  switch (node.type) {
    case "text":
      return <MarkedText text={node.text ?? ""} marks={node.marks ?? []} />;
    case "hardBreak":
      return <br />;
    case "horizontalRule":
      return <hr className="border-border" />;
    case "heading":
      // Page headings belong to the app, so a message's do not join them.
      return (
        <p className={HEADING_CLASSES[Number(attrs.level)] ?? "font-semibold"}>
          {children}
        </p>
      );
    case "orderedList":
      return <ol start={Number(attrs.start) || 1}>{children}</ol>;
    case "codeBlock":
      return (
        <pre>
          <code>{children}</code>
        </pre>
      );
    case "taskList":
      return <ul data-type="taskList">{children}</ul>;
    case "taskItem":
      return (
        <li data-type="taskItem" data-checked={String(Boolean(attrs.checked))}>
          <span className="maki-task-item-checkbox">
            <Checkbox checked={Boolean(attrs.checked)} disabled />
          </span>
          <div>{children}</div>
        </li>
      );
    case "table":
      return (
        <div className="tableWrapper">
          <table>
            <tbody>{children}</tbody>
          </table>
        </div>
      );
    case "image": {
      const url = text("src");
      const stored = storedFileUrl(url);
      if (!stored) {
        return <ExternalLink url={url}>{text("alt") || url}</ExternalLink>;
      }
      return (
        // A fixed height keeps the reading position while images load.
        <a
          href={stored}
          target="_blank"
          rel="noopener noreferrer"
          className="block h-56 w-fit max-w-full"
        >
          <img
            src={stored}
            alt={text("alt")}
            loading="lazy"
            className="h-full max-w-full rounded-md object-scale-down object-left"
          />
        </a>
      );
    }
    case "attachmentCard": {
      const url = text("url");
      return (
        <span className="maki-attachment-node">
          <AttachmentCardLink
            url={storedFileUrl(url) ?? url}
            filename={text("filename") || url}
            mimeType={text("mimeType")}
            size={Number(attrs.size) || 0}
          />
        </span>
      );
    }
    case "embedBlock": {
      const url = text("url");
      const source = getEmbedSource(url);
      if (!source) return <ExternalLink url={url}>{url}</ExternalLink>;
      return (
        <div data-type="maki-embed" className="max-w-md">
          <iframe
            src={source}
            title={url}
            loading="lazy"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      );
    }
    case "makiIssueLink": {
      // Without its title, which a reader may have no right to see.
      const url = text("url");
      return <ExternalLink url={url}>{text("issueKey") || url}</ExternalLink>;
    }
    case "makiMention":
      return <span className="maki-mention">@{text("label")}</span>;
    default: {
      const tag = BLOCK_TAGS[node.type ?? ""];
      return tag ? createElement(tag, null, children) : children;
    }
  }
}

/**
 * A message as React elements, not an editor per message and never as HTML.
 */
export const MessageBody = memo(function MessageBody({
  messageId,
  body,
  className,
}: {
  messageId?: string;
  body: string;
  className?: string;
}) {
  const nodes = useMemo(() => {
    try {
      return parseChatMarkdown(body).content;
    } catch {
      return [{ type: "paragraph", content: [{ type: "text", text: body }] }];
    }
  }, [body]);

  return (
    <div
      data-message-id={messageId}
      className={cn(
        "maki-comment-editor-prose [&_.maki-attachment-card]:no-underline! [&_.maki-attachment-node]:me-2 space-y-1 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]",
        className,
      )}
    >
      {renderNodes(nodes)}
    </div>
  );
});
