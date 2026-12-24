import { execFileSync } from "child_process";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    testDbTemplate: string;
  }
}

const backendRoot = path.resolve(__dirname, "../../");

export default ({ provide }: TestProject) => {
  const prismaRoot = path.dirname(require.resolve("prisma/package.json"));
  const hash = createHash("sha256")
    .update(fs.readFileSync(path.join(backendRoot, "prisma/schema.prisma")))
    .update(fs.readFileSync(path.join(prismaRoot, "package.json")))
    .digest("hex")
    .slice(0, 16);
  const cacheDir = path.join(backendRoot, "node_modules/.cache/excalidash");
  const template = path.join(cacheDir, `test-${hash}.db`);

  if (!fs.existsSync(template)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    const building = `${template}.${process.pid}`;
    execFileSync(
      process.execPath,
      [
        path.join(prismaRoot, "build/index.js"),
        "db",
        "push",
        "--skip-generate",
      ],
      {
        cwd: backendRoot,
        env: {
          ...process.env,
          DATABASE_PROVIDER: "sqlite",
          DATABASE_URL: `file:${building}`,
        },
        stdio: "pipe",
      },
    );
    fs.renameSync(building, template);
  }

  provide("testDbTemplate", template);
};
