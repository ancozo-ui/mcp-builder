import fs from "fs/promises";
import path from "path";
import type { ProjectFile } from "../types.js";

export async function writeProjectFiles(
  outputDir: string,
  files: ProjectFile[]
): Promise<void> {
  await fs.mkdir(outputDir, { recursive: true });

  for (const file of files) {
    const fullPath = path.join(outputDir, file.path);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, file.content, "utf-8");
    console.log(`  📄 ${file.path}`);
  }
}

export async function writeJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), "utf-8");
}
