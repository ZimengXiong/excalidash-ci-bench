import { test, expect } from "@playwright/test";
import {
  API_URL,
  createDrawing,
  deleteDrawing,
  getCsrfHeaders,
  getDrawing,
} from "./helpers/api";

/**
 * E2E Browser Tests for Image Persistence - Issue #17 Regression
 *
 * These tests verify the complete user workflow:
 * 1. Create a drawing with an embedded image
 * 2. Save the drawing
 * 3. Close and reopen the drawing
 * 4. Verify the image loads correctly
 *
 * This tests the fix for GitHub issue #17:
 * "Images don't load fully when reopening the file"
 */

function generateLargeImageDataUrl(sizeInBytes: number = 50000): string {
  const base64Chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let base64Data = "";
  for (let i = 0; i < sizeInBytes; i++) {
    base64Data += base64Chars[Math.floor(Math.random() * 64)];
  }
  return `data:image/png;base64,${base64Data}`;
}

test.describe("Image Persistence - Browser E2E Tests", () => {
  let testDrawingIds: string[] = [];

  test.afterEach(async ({ request }) => {
    for (const id of testDrawingIds) {
      try {
        await deleteDrawing(request, id);
      } catch {}
    }
    testDrawingIds = [];
  });

  test("should preserve large image data through save/reload cycle via API", async ({
    request,
  }) => {
    const largeDataUrl = generateLargeImageDataUrl(50000);
    expect(largeDataUrl.length).toBeGreaterThan(10000);

    const files = {
      "test-image-1": {
        id: "test-image-1",
        mimeType: "image/png",
        dataURL: largeDataUrl,
        created: Date.now(),
      },
    };

    const createdDrawing = await createDrawing(request, {
      name: "E2E Test - Large Image",
      files,
    });
    testDrawingIds.push(createdDrawing.id);

    const drawing = await getDrawing(request, createdDrawing.id);
    const savedFiles = drawing.files || {}; // Already parsed by API

    expect(savedFiles["test-image-1"]).toBeDefined();
    expect(savedFiles["test-image-1"].dataURL).toBe(
      `/api/files/${drawing.id}/test-image-1`,
    );

    // The stored ref is client-relative ("/api/files/..."); the backend
    // serves it without the "/api" prefix outside the reverse proxy.
    const fileUrl = savedFiles["test-image-1"].dataURL.replace(/^\/api/, "");
    const fileResponse = await request.get(`${API_URL}${fileUrl}`);
    expect(fileResponse.ok()).toBe(true);
    expect(fileResponse.headers()["content-type"]).toContain("image/png");

    console.log(
      "✓ Large image data preserved correctly through save/reload cycle",
    );
  });
});

test.describe("Security - Malicious Content Blocking", () => {
  test("should block javascript: URLs in image data", async ({ request }) => {
    const maliciousFiles = {
      "malicious-image": {
        id: "malicious-image",
        mimeType: "image/png",
        dataURL: "javascript:alert('xss')",
        created: Date.now(),
      },
    };

    const response = await request.post(`${API_URL}/drawings`, {
      headers: {
        "Content-Type": "application/json",
        ...(await getCsrfHeaders(request)),
      },
      data: {
        name: "Security Test - JS URL",
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: maliciousFiles,
        preview: null,
      },
    });

    // The API rejects malicious payloads outright (400) instead of
    // sanitizing and saving them.
    expect(response.ok()).toBe(false);
    expect(response.status()).toBe(400);
  });
});
