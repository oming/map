import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { HarvestOutput } from "./translate.js";

const exec = promisify(execFile);

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function harvestTrafficStyle(
  stylePath: string,
): Promise<HarvestOutput> {
  const script = join(__dirname, "harvest.cjs");

  const { stdout, stderr } = await exec("node", [script, stylePath], {
    maxBuffer: 50 * 1024 * 1024, // 50MB
  });

  if (stderr) {
    console.warn(stderr);
  }

  if (!stdout.trim()) {
    throw new Error(
      "harvest.cjs가 빈 출력을 반환했습니다. 하위 프로세스 stderr를 확인하세요.",
    );
  }

  try {
    return JSON.parse(stdout);
  } catch (e) {
    throw new Error(
      `harvest.cjs 출력 JSON 파싱 실패: ${(e as Error).message}\n  stdout (앞부분): ${stdout.slice(0, 2000)}`,
    );
  }
}
