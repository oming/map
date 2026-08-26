import { join } from "node:path";
import { rm } from "node:fs/promises";

import { loadEnvFile, resolveVworldApiKey } from "../shared/env.js";
import { downloadStyle } from "../shared/download-style.js";
import { getProjectRoot } from "../shared/project-root.js";
import { harvestTrafficStyle } from "./lib/harvest.js";
import { translateHarvest } from "./lib/translate.js";
import { writeTrafficLayers } from "./lib/write.js";

async function main(): Promise<void> {
  const projectRoot = getProjectRoot();
  loadEnvFile(join(projectRoot, ".env.local"));

  const apiKey = resolveVworldApiKey();

  if (!apiKey) {
    console.error("⚠ NEXT_PUBLIC_VWORLD_API_KEY 환경 변수가 설정되지 않았습니다.");
    console.error(
      "  export NEXT_PUBLIC_VWORLD_API_KEY=<your-key> 또는 .env.local 파일을 확인하세요.",
    );
    process.exit(1);
  }

  console.log("=== V-World Traffic Style Builder ===\n");

  let tempDir: string | null = null;

  try {
    console.log("[1/4] V-World 도로 스타일 파일(vectorStyleTraffic) 다운로드");
    const { tempDir: td, stylePath } = await downloadStyle(
      apiKey,
      "vectorStyleTraffic",
    );
    tempDir = td;

    console.log("\n[2/4] fnKaisStyle 채집 (source-layer × zoom × 속성값 전수)");
    const harvest = await harvestTrafficStyle(stylePath);
    console.log(
      `      -> hit ${harvest.hits.length}개, 오류 ${harvest.errorCount}개`,
    );
    if (harvest.errorCount > 0) {
      throw new Error(
        `채집 중 ${harvest.errorCount}건의 오류가 발생했습니다 — 위 로그를 확인하세요.`,
      );
    }

    console.log("\n[3/4] MapLibre 레이어로 변환 중...");
    const layers = translateHarvest(harvest);
    const sourceLayerCount = new Set(
      harvest.hits.map((h) => h.sourceLayer),
    ).size;
    console.log(
      `      -> layer 수: ${layers.length} (source-layer 수: ${sourceLayerCount} + 정적 오버라이드 2개)`,
    );

    console.log();
    await writeTrafficLayers(layers);
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  }

  console.log("\n=== 완료 ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
