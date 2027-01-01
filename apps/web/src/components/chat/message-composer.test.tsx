import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UploadedAsset } from "@/lib/upload-task-image";
import { CHAT_COMPOSER_ID, MessageComposer } from "./message-composer";

vi.mock("@/hooks/queries/workspace/use-active-workspace", () => ({
  default: () => ({ data: { id: "w1" } }),
}));
vi.mock(
  "@/hooks/queries/workspace-users/use-get-active-workspace-users",
  () => ({ useGetActiveWorkspaceUsers: () => ({ data: undefined }) }),
);

// jsdom has no layout, which the editor reads to keep the cursor in view.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();
Element.prototype.getClientRects = () => [] as unknown as DOMRectList;

// Recent Node versions shadow jsdom's localStorage with an unset global.
vi.hoisted(() => {
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  });
});

const onSend = vi.fn();
const onUpload = vi.fn<(file: File) => Promise<UploadedAsset>>();

function Composer({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MessageComposer
        label="Message everyone"
        value={value}
        onChange={setValue}
        onSend={onSend}
        onUpload={onUpload}
      />
    </QueryClientProvider>
  );
}

async function open(initial: string) {
  const view = render(<Composer initial={initial} />);
  const editable = await waitFor(() => {
    const element = document.getElementById(CHAT_COMPOSER_ID);
    if (!element?.textContent && initial) throw new Error("not ready");
    return element as HTMLElement;
  });
  return { ...view, editable };
}

describe("MessageComposer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  afterEach(cleanup);

  it("sends Markdown on Enter and names the audience", async () => {
    const { editable } = await open("**hi** there");
    expect(editable.getAttribute("aria-labelledby")).toBe(
      screen.getByText("Message everyone").id,
    );
    fireEvent.keyDown(editable, { key: "Enter" });
    expect(onSend).toHaveBeenCalledExactlyOnceWith("**hi** there");
  });

  it("continues a list on Enter and sends it on Ctrl+Enter", async () => {
    const { editable } = await open("- one");
    fireEvent.keyDown(editable, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(editable, { key: "Enter", ctrlKey: true });
    expect(onSend).toHaveBeenCalledOnce();
  });

  it("starts a paragraph on Shift+Enter, where Markdown works again", async () => {
    const { editable } = await open("one");
    fireEvent.keyDown(editable, { key: "Enter", shiftKey: true });
    expect(editable.querySelectorAll("p")).toHaveLength(2);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("writes lines on Enter in the larger box, and shrinks after sending", async () => {
    const { editable } = await open("one");
    const expand = screen.getByRole("button", {
      name: "Larger text box",
    });
    fireEvent.click(expand);
    fireEvent.keyDown(editable, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(editable, { key: "Enter", ctrlKey: true });
    expect(onSend).toHaveBeenCalledOnce();
    expect(expand).toHaveAttribute("aria-pressed", "false");
  });

  it("formats from the toolbar and shows what is active", async () => {
    await open("one");
    const list = screen.getByRole("button", {
      name: "Bulleted list",
    });
    fireEvent.click(list);
    await waitFor(() => expect(list).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledWith("- one");
  });

  it("does not send the message when a link is added", async () => {
    await open("one");
    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    const url = await screen.findByPlaceholderText("https://");
    fireEvent.submit(url.closest("form") as HTMLFormElement);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("holds the message until its file has uploaded", async () => {
    let finish: (asset: UploadedAsset) => void = () => {};
    onUpload.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { container, editable } = await open("look");
    const file = new File(["x"], "plan.pdf", { type: "application/pdf" });
    fireEvent.change(
      container.querySelector('input[type="file"]') as HTMLInputElement,
      { target: { files: [file] } },
    );
    const send = screen.getByRole("button", {
      name: "Send",
    }) as HTMLButtonElement;
    await waitFor(() => expect(send.disabled).toBe(true));
    fireEvent.keyDown(editable, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();

    await act(async () =>
      finish({
        url: "http://localhost:1337/api/chat/w1/files/f1",
        alt: "plan",
        filename: "plan.pdf",
        kind: "attachment",
        mimeType: "application/pdf",
        size: 1,
      }),
    );
    await waitFor(() => expect(send.disabled).toBe(false));
    fireEvent.click(send);
    expect(onSend.mock.calls[0][0]).toContain("/api/chat/w1/files/f1");
    expect(onSend.mock.calls[0][0]).toContain("look");
  });
});
