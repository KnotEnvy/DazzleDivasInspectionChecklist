import { afterEach, describe, expect, it, vi } from "vitest";
import { copyTextToClipboard } from "@/lib/clipboard";

function stubDocument(execResult: boolean | (() => boolean)) {
  const textarea = {
    value: "",
    tabIndex: 0,
    style: {} as Record<string, string>,
    setAttribute: vi.fn(),
    focus: vi.fn(),
    select: vi.fn(),
    setSelectionRange: vi.fn(),
    remove: vi.fn(),
  };
  const previousFocus = { focus: vi.fn() };
  const execCommand = vi.fn(() => (typeof execResult === "function" ? execResult() : execResult));
  const appendChild = vi.fn();
  vi.stubGlobal("document", {
    activeElement: previousFocus,
    body: { appendChild },
    createElement: vi.fn(() => textarea),
    execCommand,
  });
  return { textarea, previousFocus, execCommand, appendChild };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("copyTextToClipboard", () => {
  it("uses the async Clipboard API when it is available", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const doc = stubDocument(true);

    await expect(copyTextToClipboard("4821")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("4821");
    expect(doc.execCommand).not.toHaveBeenCalled();
  });

  it("falls back to a hidden textarea when the Clipboard API rejects", async () => {
    const writeText = vi.fn(async () => {
      throw new Error("NotAllowedError");
    });
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const doc = stubDocument(true);

    await expect(copyTextToClipboard("Lockbox on porch rail")).resolves.toBe(true);
    expect(doc.textarea.value).toBe("Lockbox on porch rail");
    expect(doc.appendChild).toHaveBeenCalledWith(doc.textarea);
    expect(doc.textarea.setSelectionRange).toHaveBeenCalledWith(0, "Lockbox on porch rail".length);
    expect(doc.execCommand).toHaveBeenCalledWith("copy");
    expect(doc.textarea.remove).toHaveBeenCalled();
    expect(doc.previousFocus.focus).toHaveBeenCalled();
  });

  it("falls back when there is no Clipboard API at all", async () => {
    vi.stubGlobal("navigator", {});
    const doc = stubDocument(true);
    await expect(copyTextToClipboard("2468")).resolves.toBe(true);
    expect(doc.execCommand).toHaveBeenCalledWith("copy");
  });

  it("reports failure and still cleans up when the fallback cannot copy", async () => {
    vi.stubGlobal("navigator", {});
    const refused = stubDocument(false);
    await expect(copyTextToClipboard("2468")).resolves.toBe(false);
    expect(refused.textarea.remove).toHaveBeenCalled();

    const throwing = stubDocument(() => {
      throw new Error("blocked");
    });
    await expect(copyTextToClipboard("2468")).resolves.toBe(false);
    expect(throwing.textarea.remove).toHaveBeenCalled();
  });

  it("returns false with no clipboard and no document, and for empty text", async () => {
    await expect(copyTextToClipboard("2468")).resolves.toBe(false);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await expect(copyTextToClipboard("")).resolves.toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });
});
