// 레시피 파이프라인(run.ts + recipes/)을 쓰지 않는 이유 — 입력이 로컬 파일이 아니라
// data.go.kr OpenAPI라 페이지네이션·재시도·에러코드 해석이 필요하다(build-festival.ts와
// 동일한 이유, README 참고). 휴지통은 시작/종료일 개념이 없어 festival과 달리 날짜
// 필터링은 하지 않는다.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";

import { loadEnvFile } from "../shared/env.js";
import { getProjectRoot } from "../shared/project-root.js";
import { isInKoreaBBox, roundCoord, nfc, type Feature } from "./lib/geojson.js";
import { writeDatasetGeojson } from "./lib/output.js";
import {
  DATA_GO_KR_ERROR_MESSAGES,
  extractDataGoKrItems,
  fetchDataGoKrPage,
} from "./lib/data-go-kr.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const API_URL = "https://api.data.go.kr/openapi/tn_pubr_public_trash_can_api";
const NUM_OF_ROWS = 1000; // 문서상 최대값
// 전국 단위 시설물 데이터라 festival(수백 건)보다 훨씬 많을 수 있어 넉넉하게 잡는다.
// 루프는 totalCount에 도달하면 멈추므로 이 값은 안전장치일 뿐이다.
const MAX_PAGES = 500;

// docs/공공데이터/전국휴지통표준데이터.md의 "응답 항목" 표는 대문자 스네이크 케이스로
// 적혀 있지만(INSTL_PLC_NM 등), 실제 API 응답은 festival과 같은 camelCase다 — 문서
// 표기와 실응답 필드명이 다른 흔한 케이스라 raw fetch로 실응답을 직접 확인해서 맞췄다.
interface TrashItem {
  instlPlcNm?: string;
  ctpvNm?: string;
  sggNm?: string;
  lctnRoadNm?: string;
  lctnLotnoAddr?: string;
  lat?: string;
  lot?: string;
  actlPstn?: string;
  trashCanKnd?: string;
  mngInstNm?: string;
  mngInstTelno?: string;
  crtrYmd?: string;
}

async function main(): Promise<void> {
  loadEnvFile(join(__dirname, "../..", ".env.local"));
  const apiKey = process.env.DATA_GO_KR_TRASH_KEY;
  if (!apiKey) {
    console.error("⚠ DATA_GO_KR_TRASH_KEY 환경 변수가 설정되지 않았습니다.");
    console.error(
      "  https://www.data.go.kr/data/15129450/openapi.do 에서 발급받은 일반 인증키(Decoding)를",
    );
    console.error("  .env.local의 DATA_GO_KR_TRASH_KEY에 넣으세요.");
    process.exit(1);
  }

  const root = getProjectRoot();

  console.log("=== Data Builder: trash ===\n");
  console.log("[1/3] API 페이징 호출");

  const rawItems: TrashItem[] = [];
  let totalCount = Infinity;
  for (let pageNo = 1; pageNo <= MAX_PAGES && rawItems.length < totalCount; pageNo++) {
    const data = await fetchDataGoKrPage<TrashItem>(API_URL, apiKey, pageNo, NUM_OF_ROWS);
    const { resultCode, resultMsg } = data.header;
    if (resultCode !== "00") {
      console.error(
        `⚠ API 에러 (page ${pageNo}): ${resultCode} ${DATA_GO_KR_ERROR_MESSAGES[resultCode] ?? resultMsg}`,
      );
      process.exit(1);
    }

    const items = extractDataGoKrItems(data.body);
    totalCount = data.body?.totalCount ?? items.length;
    if (items.length === 0) break;
    rawItems.push(...items);
    console.log(`      -> page ${pageNo}: ${items.length}건 (누적 ${rawItems.length}/${totalCount})`);
  }

  if (rawItems.length < totalCount) {
    console.warn(
      `      ⚠ 페이지 상한(${MAX_PAGES})에 도달해 ${rawItems.length}/${totalCount}건만 가져왔습니다.`,
    );
  }

  console.log(
    "\n[2/3] GeoJSON 변환 (bbox 검증 + 좌표 5자리 절삭 + NFC 정규화 + 완전 중복 제거)",
  );

  const features: Feature[] = [];
  const seen = new Set<string>();
  let droppedNoCoord = 0;
  let droppedOutOfBBox = 0;
  let dedupRemoved = 0;

  for (const item of rawItems) {
    const lat = Number(item.lat);
    const lon = Number(item.lot);
    if (!item.lat || !item.lot || Number.isNaN(lat) || Number.isNaN(lon)) {
      droppedNoCoord++;
      continue;
    }
    if (!isInKoreaBBox(lon, lat)) {
      droppedOutOfBBox++;
      continue;
    }

    const roundedLon = roundCoord(lon);
    const roundedLat = roundCoord(lat);
    const detailPosition = nfc((item.actlPstn ?? "").trim());
    const roadAddress = nfc((item.lctnRoadNm ?? "").trim());
    // 설치장소명이 비어 있는 행이 흔해 세부위치 → 도로명주소 순으로 폴백해
    // 상세보기 제목이 빈 채로 뜨지 않게 한다.
    const name = nfc((item.instlPlcNm ?? "").trim()) || detailPosition || roadAddress;
    const kind = nfc((item.trashCanKnd ?? "").trim());
    const signature = `${name}||${kind}||${roundedLon}||${roundedLat}`;
    if (seen.has(signature)) {
      dedupRemoved++;
      continue;
    }
    seen.add(signature);

    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [roundedLon, roundedLat] },
      properties: {
        name,
        kind,
        roadAddress,
        parcelAddress: nfc((item.lctnLotnoAddr ?? "").trim()),
        detailPosition,
        managingOrg: nfc((item.mngInstNm ?? "").trim()),
        managingPhone: (item.mngInstTelno ?? "").trim(),
        baseDate: (item.crtrYmd ?? "").trim(),
      },
    });
  }

  console.log(
    `      -> ${features.length}건 (좌표없음 ${droppedNoCoord}, bbox이탈 ${droppedOutOfBBox}, 중복제거 ${dedupRemoved})`,
  );

  console.log("\n[3/3] 파일 쓰기");
  const outPath = writeDatasetGeojson(root, "trash", {
    type: "FeatureCollection",
    features,
  });
  console.log(`      -> ${outPath}`);

  const cacheDir = join(__dirname, "cache");
  mkdirSync(cacheDir, { recursive: true });
  const statsPath = join(cacheDir, "trash.stats.json");
  writeFileSync(
    statsPath,
    JSON.stringify(
      {
        builtAt: new Date().toISOString(),
        totalFetched: rawItems.length,
        droppedNoCoord,
        droppedOutOfBBox,
        dedupRemoved,
        featuresWritten: features.length,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  console.log(`      -> ${statsPath}`);

  console.log("\n=== 완료 ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
