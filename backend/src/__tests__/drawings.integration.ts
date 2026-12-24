/**
 * Integration tests for Drawing API - Image Persistence
 *
 * These tests specifically target the bug from GitHub issue #17:
 * "Images don't load fully when reopening the file"
 *
 * The root cause was that sanitizeDrawingData() was truncating all strings
 * in the files object to 10000 characters, which corrupted base64 image data URLs.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { createSampleFilesObject } from "./testUtils";
import {
  sanitizeDrawingData,
  validateImportedDrawing,
  configureSecuritySettings,
  resetSecuritySettings,
  DrawingSanitizationError,
  MAX_ELEMENT_TEXT_LENGTH,
} from "../security";
describe("Security Sanitization - Image Data URLs", () => {
  beforeEach(() => {
    resetSecuritySettings();
  });
  describe("configurable size limits", () => {
    it("should reject (413, not blank) a dataURL exceeding the configured limit", () => {
      configureSecuritySettings({ maxDataUrlSize: 1000 });
      const largeDataUrl = "data:image/png;base64," + "A".repeat(2000);
      const files = {
        "file-1": {
          id: "file-1",
          mimeType: "image/png",
          dataURL: largeDataUrl,
          created: Date.now(),
        },
      };
      let thrown: unknown;
      try {
        sanitizeDrawingData({
          elements: [],
          appState: { viewBackgroundColor: "#ffffff" },
          files,
        });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(DrawingSanitizationError);
      expect((thrown as DrawingSanitizationError).statusCode).toBe(413);
      expect((thrown as DrawingSanitizationError).fileId).toBe("file-1");
    });
  });
  describe("sanitizeDrawingData - files handling", () => {
    it("should preserve small image data URLs unchanged", () => {
      const files = createSampleFilesObject(1, "small");
      const originalDataUrl = Object.values(files)[0].dataURL;
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files,
      });
      const resultFiles = result.files as Record<string, any>;
      const resultDataUrl = Object.values(resultFiles)[0]?.dataURL;
      expect(resultDataUrl).toBe(originalDataUrl);
      expect(resultDataUrl.length).toBe(originalDataUrl.length);
    });
    it("should preserve svg image data URLs", () => {
      const svgDataUrl =
        "data:image/svg+xml;base64," +
        Buffer.from(
          "<svg xmlns='http://www.w3.org/2000/svg' width='120' height='80'><rect width='120' height='80' fill='#4f46e5'/></svg>",
        ).toString("base64");
      const files = {
        "file-1": {
          id: "file-1",
          mimeType: "image/svg+xml",
          dataURL: svgDataUrl,
          created: Date.now(),
        },
      };
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files,
      });
      const resultFiles = result.files as Record<string, any>;
      const resultDataUrl = resultFiles["file-1"].dataURL;
      expect(resultDataUrl).toBe(svgDataUrl);
    });
    it("should preserve large image data URLs (>10000 chars) - REGRESSION TEST for issue #17", () => {
      const files = createSampleFilesObject(1, "large");
      const originalDataUrl = Object.values(files)[0].dataURL;
      expect(originalDataUrl.length).toBeGreaterThan(10000);
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files,
      });
      const resultFiles = result.files as Record<string, any>;
      const resultDataUrl = Object.values(resultFiles)[0]?.dataURL;
      expect(resultDataUrl.length).toBe(originalDataUrl.length);
      expect(resultDataUrl).toBe(originalDataUrl);
    });
    it("should reject (400) a dataURL whose base64 body contains script tags", () => {
      const maliciousFiles = {
        "file-1": {
          id: "file-1",
          mimeType: "image/png",
          dataURL: "data:image/png;base64,<script>alert('xss')</script>AAAA",
          created: Date.now(),
        },
      };
      let thrown: unknown;
      try {
        sanitizeDrawingData({
          elements: [],
          appState: { viewBackgroundColor: "#ffffff" },
          files: maliciousFiles,
        });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(DrawingSanitizationError);
      expect((thrown as DrawingSanitizationError).statusCode).toBe(400);
      expect((thrown as DrawingSanitizationError).fileId).toBe("file-1");
    });
    it("should reject (400) a javascript: protocol dataURL", () => {
      const maliciousFiles = {
        "file-1": {
          id: "file-1",
          mimeType: "image/png",
          dataURL: "javascript:alert('xss')",
          created: Date.now(),
        },
      };
      let thrown: unknown;
      try {
        sanitizeDrawingData({
          elements: [],
          appState: { viewBackgroundColor: "#ffffff" },
          files: maliciousFiles,
        });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(DrawingSanitizationError);
      expect((thrown as DrawingSanitizationError).statusCode).toBe(400);
      expect((thrown as DrawingSanitizationError).fileId).toBe("file-1");
    });
    it("should handle null files object", () => {
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: null,
      });
      expect(result.files).toBeNull();
    });
    it("should handle empty files object", () => {
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: {},
      });
      expect(result.files).toEqual({});
    });
    it("should sanitize non-dataURL string properties in files", () => {
      const files = {
        "file-1": {
          id: "<script>alert('xss')</script>",
          mimeType: "image/png<script>",
          dataURL:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
          created: Date.now(),
        },
      };
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files,
      });
      const resultFiles = result.files as Record<string, any>;
      expect(resultFiles["file-1"].id).not.toContain("<script>");
      expect(resultFiles["file-1"].mimeType).not.toContain("<script>");
      expect(resultFiles["file-1"].dataURL).toBe(files["file-1"].dataURL);
    });
    it("should handle case-insensitive image MIME types", () => {
      const files = {
        "file-1": {
          id: "file-1",
          mimeType: "IMAGE/PNG",
          dataURL:
            "data:IMAGE/PNG;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
          created: Date.now(),
        },
      };
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files,
      });
      const resultFiles = result.files as Record<string, any>;
      expect(resultFiles["file-1"].dataURL).toBe(files["file-1"].dataURL);
    });
  });
  describe("sanitizeDrawingData - preview svg handling", () => {
    it("should preserve safe SVG layout attributes needed for thumbnail rendering", () => {
      const preview = [
        '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 728.39453125 606.908203125" width="1456.7890625" height="1213.81640625" preserveAspectRatio="xMidYMid meet">',
        '<rect x="0" y="0" width="728.39453125" height="606.908203125" fill="#ffffff"></rect>',
        '<path d="M0 0 L20 20" stroke="#000" stroke-linecap="round"></path>',
        "</svg>",
      ].join("");
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: {},
        preview,
      });
      expect(result.preview).toContain(
        'viewBox="0 0 728.39453125 606.908203125"',
      );
      expect(result.preview).toContain('preserveAspectRatio="xMidYMid meet"');
      expect(result.preview).toContain('stroke-linecap="round"');
      expect(result.preview).toContain('xmlns="http://www.w3.org/2000/svg"');
    });
    it("should preserve safe embedded image previews", () => {
      const preview = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">',
        '<image x="0" y="0" width="40" height="40" href="data:image/png;base64,AAAA"></image>',
        "</svg>",
      ].join("");
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: {},
        preview,
      });
      expect(result.preview).toContain("<image");
      expect(result.preview).toContain('href="data:image/png;base64,AAAA"');
    });
    it("should remove embedded images with unsafe href values", () => {
      const preview = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">',
        '<image x="0" y="0" width="40" height="40" href="javascript:alert(1)"></image>',
        '<rect x="0" y="0" width="10" height="10" fill="#000"></rect>',
        "</svg>",
      ].join("");
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: {},
        preview,
      });
      expect(result.preview).not.toContain("<image");
      expect(result.preview).toContain("<rect");
    });
    it("should preserve safe defs/pattern image structures used by Excalidraw exports", () => {
      const preview = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
        '<defs><pattern id="p1" width="1" height="1" patternUnits="objectBoundingBox">',
        '<image href="data:image/png;base64,AAAA" width="100" height="100"></image>',
        "</pattern></defs>",
        '<rect x="0" y="0" width="100" height="100" fill="url(#p1)"></rect>',
        "</svg>",
      ].join("");
      const result = sanitizeDrawingData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: {},
        preview,
      });
      expect(result.preview).toContain("<defs>");
      expect(result.preview).toContain("<pattern");
      expect(result.preview).toContain('id="p1"');
      expect(result.preview).toContain("<image");
      expect(result.preview).toContain('fill="url(#p1)"');
    });
  });
  describe("validateImportedDrawing - with files", () => {
    it("should validate drawing with embedded images", () => {
      const files = createSampleFilesObject(2, "large");
      const drawing = {
        elements: [
          {
            id: "img-1",
            type: "image",
            fileId: Object.keys(files)[0],
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            angle: 0,
            version: 1,
            versionNonce: 1,
          },
        ],
        appState: { viewBackgroundColor: "#ffffff" },
        files,
      };
      const isValid = validateImportedDrawing(drawing);
      expect(isValid).toBe(true);
    });
    it("should reject drawing with malicious content in files", () => {
      const drawing = {
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: {
          "file-1": { id: "file-1", dataURL: "javascript:alert('xss')" },
        },
      };
      const isValid = validateImportedDrawing(drawing);
      expect(isValid).toBe(false);
    });
  });
});

describe("Security Sanitization - element text length", () => {
  const sanitize = (elements: any[]) =>
    sanitizeDrawingData({
      elements,
      appState: { viewBackgroundColor: "#ffffff" },
    }).elements as any[];

  it("keeps long text and originalText intact past the old 5000 character cut", () => {
    const longText = "line of a long cheat sheet\n".repeat(400); // ~11k chars
    expect(longText.length).toBeGreaterThan(5000);
    const [el] = sanitize([
      { id: "t1", type: "text", text: longText, originalText: longText },
    ]);
    expect(el.text).toBe(longText);
    expect(el.originalText).toBe(longText);
  });

  it("caps text and originalText at the same limit so they stay consistent", () => {
    const huge = "a".repeat(MAX_ELEMENT_TEXT_LENGTH + 1234);
    const [el] = sanitize([
      { id: "t1", type: "text", text: huge, originalText: huge },
    ]);
    expect(el.text).toHaveLength(MAX_ELEMENT_TEXT_LENGTH);
    expect(el.originalText).toBe(el.text);
  });

  it("strips control characters from originalText like it does for text", () => {
    const [el] = sanitize([
      {
        id: "t1",
        type: "text",
        text: "a\u0000b<c> & d",
        originalText: "a\u0000b<c> & d",
      },
    ]);
    expect(el.text).toBe("ab<c> & d");
    expect(el.originalText).toBe("ab<c> & d");
  });

  it("leaves elements without originalText alone", () => {
    const [el] = sanitize([{ id: "t1", type: "text", text: "hi" }]);
    expect(el.text).toBe("hi");
    expect("originalText" in el).toBe(false);
  });
});
