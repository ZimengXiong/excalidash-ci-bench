import { test, expect } from "@playwright/test";
import {
  API_URL,
  createDrawing,
  updateDrawing,
  deleteDrawing,
  getDrawing,
  getCsrfHeaders,
} from "./helpers/api";

test.describe("Drawing Version History", () => {
  let createdDrawingIds: string[] = [];

  test.afterEach(async ({ request }) => {
    for (const id of createdDrawingIds) {
      try {
        await deleteDrawing(request, id);
      } catch {}
    }
    createdDrawingIds = [];
  });

  test("should not create snapshots for non-scene updates", async ({
    request,
  }) => {
    const drawing = await createDrawing(request, { name: "No Snapshot Test" });
    createdDrawingIds.push(drawing.id);

    const historyBefore = await request.get(
      `${API_URL}/drawings/${drawing.id}/history`,
    );
    const beforeData = await historyBefore.json();
    const initialCount = beforeData.totalCount;

    // Name-only update (not a scene update)
    await updateDrawing(request, drawing.id, { name: "Renamed" } as any);

    const historyAfter = await request.get(
      `${API_URL}/drawings/${drawing.id}/history`,
    );
    const afterData = await historyAfter.json();
    expect(afterData.totalCount).toBe(initialCount);
  });

  test("should restore a snapshot and backup current state", async ({
    request,
  }) => {
    // Create drawing with initial elements
    const drawing = await createDrawing(request, {
      name: "Restore Test",
      elements: [
        { id: "v1-el", type: "rectangle", x: 0, y: 0, width: 50, height: 50 },
      ] as any,
    });
    createdDrawingIds.push(drawing.id);

    // Update to create a snapshot of v1
    await updateDrawing(request, drawing.id, {
      elements: [
        { id: "v2-el", type: "ellipse", x: 100, y: 100, width: 80, height: 80 },
      ] as any,
      version: drawing.version,
    });

    // Get snapshot (should be v1 state)
    const historyResp = await request.get(
      `${API_URL}/drawings/${drawing.id}/history`,
    );
    const history = await historyResp.json();
    const snapshotId = history.snapshots[0].id;

    // Count snapshots before restore
    const countBefore = history.totalCount;

    // Restore
    const headers = await getCsrfHeaders(request);
    const restoreResp = await request.post(
      `${API_URL}/drawings/${drawing.id}/history/${snapshotId}/restore`,
      { headers },
    );
    expect(restoreResp.ok()).toBe(true);

    // Verify drawing was restored
    const restored = await getDrawing(request, drawing.id);
    expect(
      restored.elements?.map(({ id, isDeleted }: any) => [
        id,
        Boolean(isDeleted),
      ]),
    ).toEqual([
      ["v1-el", false],
      ["v2-el", true],
    ]);

    // Verify a backup snapshot was created (count should increase by 1)
    const historyAfter = await request.get(
      `${API_URL}/drawings/${drawing.id}/history`,
    );
    const afterData = await historyAfter.json();
    expect(afterData.totalCount).toBe(countBefore + 1);
    const backup = afterData.snapshots.find(
      (snapshot: { id: string }) => snapshot.id !== snapshotId,
    );
    const backupResp = await request.get(
      `${API_URL}/drawings/${drawing.id}/history/${backup.id}`,
    );
    expect(backupResp.ok()).toBe(true);
    expect(
      (await backupResp.json()).elements.map((element: any) => element.id),
    ).toEqual(["v2-el"]);
  });

  test("should return 404 for non-existent snapshot", async ({ request }) => {
    const drawing = await createDrawing(request, { name: "404 Test" });
    createdDrawingIds.push(drawing.id);

    const resp = await request.get(
      `${API_URL}/drawings/${drawing.id}/history/nonexistent-id`,
    );
    expect(resp.status()).toBe(404);
  });

  test("should show history button in editor", async ({ page, request }) => {
    const drawing = await createDrawing(request, { name: "UI History Test" });
    createdDrawingIds.push(drawing.id);

    await page.goto(`/editor/${drawing.id}`);
    await page.waitForSelector("[class*='excalidraw'], canvas", {
      timeout: 15000,
    });

    // Trigger header visibility (may be auto-hidden)
    await page.mouse.move(640, 10);
    await page.waitForTimeout(500);

    const historyButton = page.locator('button[title="Version History"]');
    await expect(historyButton).toBeAttached();
  });
});
