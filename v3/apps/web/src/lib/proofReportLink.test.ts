import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildProofReportPath,
  buildProofReportUrl,
  copyLinkToClipboard,
  resolveProofReportOrigin,
} from "@/lib/proofReportLink";
import { shareLink } from "@/lib/nativeBridge";

const TOKEN = "Zk3-uV_9aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789a";

describe("resolveProofReportOrigin", () => {
  it("uses the page origin in a browser or installed PWA", () => {
    expect(
      resolveProofReportOrigin({
        locationOrigin: "https://hub.example.com",
        isNative: false,
        configuredWebUrl: "https://other.example.com",
        serverWebOrigin: "https://server.example.com",
      })
    ).toBe("https://hub.example.com");
  });

  it("never hands out the native app's localhost origin", () => {
    expect(
      resolveProofReportOrigin({
        locationOrigin: "https://localhost",
        isNative: true,
        configuredWebUrl: " https://hub.example.com/ ",
        serverWebOrigin: "https://server.example.com",
      })
    ).toBe("https://hub.example.com");

    expect(
      resolveProofReportOrigin({
        locationOrigin: "capacitor://localhost",
        isNative: true,
        serverWebOrigin: "https://server.example.com/path",
      })
    ).toBe("https://server.example.com");
  });

  it("returns null when the native app has no usable web origin", () => {
    expect(
      resolveProofReportOrigin({
        locationOrigin: "https://localhost",
        isNative: true,
        configuredWebUrl: "not a url",
        serverWebOrigin: null,
      })
    ).toBeNull();
    expect(resolveProofReportOrigin({ locationOrigin: "capacitor://localhost", isNative: false })).toBeNull();
  });
});

describe("buildProofReportUrl", () => {
  it("builds the public report link", () => {
    expect(buildProofReportPath(TOKEN)).toBe(`/r/${TOKEN}`);
    expect(buildProofReportUrl("https://hub.example.com", TOKEN)).toBe(
      `https://hub.example.com/r/${TOKEN}`
    );
    expect(buildProofReportUrl("https://hub.example.com/", TOKEN)).toBe(
      `https://hub.example.com/r/${TOKEN}`
    );
  });
});

describe("copyLinkToClipboard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("writes plain text when the async clipboard is available", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    expect(await copyLinkToClipboard(Promise.resolve("https://hub.example.com/r/abc"))).toBe(true);
    expect(writeText).toHaveBeenCalledWith("https://hub.example.com/r/abc");
  });

  it("reports failure when nothing can copy", async () => {
    vi.stubGlobal("navigator", {});
    expect(await copyLinkToClipboard("https://hub.example.com/r/abc")).toBe(false);

    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => undefined) } });
    expect(await copyLinkToClipboard(Promise.reject(new Error("link failed")))).toBe(false);
  });
});

describe("shareLink", () => {
  const link = { url: "https://hub.example.com/r/abc", title: "Report", text: "Palm House" };

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
    vi.unstubAllGlobals();
  });

  it("uses the Capacitor Share plugin inside the native app", async () => {
    const share = vi.fn(async () => undefined);
    (globalThis as Record<string, unknown>).window = {
      Capacitor: { isNativePlatform: () => true, Plugins: { Share: { share } } },
    };

    expect(await shareLink(link)).toBe("shared");
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: link.url, text: link.text }));

    share.mockRejectedValueOnce(new Error("Share canceled"));
    expect(await shareLink(link)).toBe("cancelled");
  });

  it("uses the Web Share API in the browser and reports a dismissed sheet", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share });

    expect(await shareLink(link)).toBe("shared");
    expect(share).toHaveBeenCalledWith(link);

    share.mockRejectedValueOnce(Object.assign(new Error("dismissed"), { name: "AbortError" }));
    expect(await shareLink(link)).toBe("cancelled");

    share.mockRejectedValueOnce(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
    expect(await shareLink(link)).toBe("unavailable");
  });

  it("asks the caller to fall back when no share sheet exists", async () => {
    vi.stubGlobal("navigator", {});
    expect(await shareLink(link)).toBe("unavailable");
  });
});
