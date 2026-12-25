import { describe, expect, it } from "vitest";
import {
  getOptimizedUploadFileName,
  getOptimizedUploadMimeType,
  getUploadPhotoDimensions,
  PHOTO_UPLOAD_MAX_DIMENSION,
  saveCapturedPhoto,
} from "./photoUploadOptimization";

describe("local capture", () => {
  it("writes six same-named captures one at a time and keeps later captures after a failed write", async () => {
    const persisted: string[] = [];
    let writers = 0;
    let peak = 0;
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, index) => {
      const file = new File([`frame-${index}`], "camera.jpg", { type: "image/jpeg" });
      return saveCapturedPhoto(file, async ({ blob }) => {
        writers += 1;
        peak = Math.max(peak, writers);
        try {
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (index === 2) throw new Error("storage full");
          persisted.push(await blob.text());
        } finally { writers -= 1; }
      });
    }));
    expect(peak).toBe(1);
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled", "rejected", "fulfilled", "fulfilled", "fulfilled"]);
    expect(persisted).toEqual(["frame-0", "frame-1", "frame-3", "frame-4", "frame-5"]);
  });
});

describe("getUploadPhotoDimensions", () => {
  it("keeps smaller images unchanged", () => {
    expect(getUploadPhotoDimensions(1400, 900)).toEqual({
      width: 1400,
      height: 900,
    });
  });

  it("scales larger landscape images down to the max dimension", () => {
    expect(getUploadPhotoDimensions(4032, 3024)).toEqual({
      width: PHOTO_UPLOAD_MAX_DIMENSION,
      height: 1200,
    });
  });

  it("scales larger portrait images down to the max dimension", () => {
    expect(getUploadPhotoDimensions(3024, 4032)).toEqual({
      width: 1200,
      height: PHOTO_UPLOAD_MAX_DIMENSION,
    });
  });
});

describe("getOptimizedUploadMimeType", () => {
  it("uses jpeg for normal photo uploads", () => {
    expect(getOptimizedUploadMimeType("image/heic")).toBe("image/jpeg");
    expect(getOptimizedUploadMimeType("image/png")).toBe("image/jpeg");
  });

  it("leaves gif uploads unchanged", () => {
    expect(getOptimizedUploadMimeType("image/gif")).toBe("image/gif");
  });
});

describe("getOptimizedUploadFileName", () => {
  it("replaces the extension with jpg for optimized photo uploads", () => {
    expect(getOptimizedUploadFileName("room-shot.heic", "image/jpeg")).toBe("room-shot.jpg");
  });

  it("adds an extension when the file name does not already have one", () => {
    expect(getOptimizedUploadFileName("room-shot", "image/jpeg")).toBe("room-shot.jpg");
  });
});
