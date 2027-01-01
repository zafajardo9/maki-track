import { render, screen } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { AttachmentCard } from "@/components/task/extensions/attachment-card";
import { MakiIssueLink } from "@/components/task/extensions/maki-issue-link";
import { MessageBody } from "./message-body";

const API = "http://localhost:1337/api";
const text = (value: string) => ({ type: "text", text: value });

function write(...content: object[]) {
  const editor = new Editor({
    extensions: [
      StarterKit,
      Markdown.configure({ markedOptions: { breaks: true, gfm: true } }),
      AttachmentCard,
      MakiIssueLink,
    ],
    content: { type: "doc", content: [{ type: "paragraph", content }] },
  });
  const markdown = editor.getMarkdown().trim();
  editor.destroy();
  return markdown;
}

describe("MessageBody", () => {
  it("renders formatting written in the editor", () => {
    const { container } = render(
      <MessageBody
        body={
          "**bold** and `code`\nnext line\n\n- one\n- two\n\n- [x] done\n\n```js\nif (a < b) {}\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |"
        }
      />,
    );
    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.querySelector("p br")).not.toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(3);
    expect(
      container.querySelector('[data-type="taskItem"]')?.textContent,
    ).toContain("done");
    expect(container.querySelector("pre")?.textContent).toBe("if (a < b) {}");
    expect(container.querySelectorAll("td")).toHaveLength(2);
  });

  it("keeps text typed after a file or a task link", () => {
    const file = {
      type: "attachmentCard",
      attrs: {
        url: `${API}/chat/w1/files/f1`,
        filename: 'Q3 "final" <v2>.pdf',
        mimeType: "application/pdf",
        size: 2048,
      },
    };
    const task = {
      type: "makiIssueLink",
      attrs: { url: "https://maki.test/task/t1", taskId: "t1" },
    };
    const { container } = render(
      <MessageBody
        body={write(file, text(" please review "), task, text(" today"))}
      />,
    );
    const card = screen.getByTitle('Q3 "final" <v2>.pdf');
    expect(card.getAttribute("href")).toBe(`${API}/chat/w1/files/f1`);
    expect(container.textContent).toContain("please review");
    expect(container.textContent).toContain("today");

    const alone = render(<MessageBody body={write(task, text(" first"))} />);
    expect(alone.container.textContent).toContain("first");
  });

  it("never runs markup or unsafe links from a message", () => {
    const { container } = render(
      <MessageBody
        body={
          '<img src=x onerror="alert(1)"><script>alert(1)</script> [go](javascript:alert(1)) <a href="javascript:alert(1)">x</a>'
        }
      />,
    );
    expect(container.querySelector("script, img, [onerror]")).toBeNull();
    for (const link of container.querySelectorAll("a"))
      expect(link.getAttribute("href")).not.toMatch(/^javascript/i);
  });

  it("loads stored images from this API and leaves other images as links", () => {
    const { container } = render(
      <MessageBody
        body={
          "![ours](https://old-host.test/api/chat/w1/files/f1)\n\n![theirs](https://tracker.test/pixel.png)"
        }
      />,
    );
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute("src")).toBe(`${API}/chat/w1/files/f1`);
    expect(screen.getByText("theirs").getAttribute("href")).toBe(
      "https://tracker.test/pixel.png",
    );
  });

  it("shows text that only looks like markup", () => {
    const body = write(text("List<String> a < b & *not bold* <div>x</div>"));
    const { container } = render(<MessageBody body={body} />);
    expect(container.textContent).toBe(
      "List<String> a < b & *not bold* <div>x</div>",
    );
  });
});
