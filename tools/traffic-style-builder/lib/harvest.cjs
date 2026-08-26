// 사용법: node harvest.cjs vectorStyleTraffic.js > harvest.json
//
// vectorStyleTraffic 응답은 poi와 마찬가지로 순수 JSON이 아니라, OpenLayers 6용
// 명령형 스타일 함수(fnKaisStyle)다. POI처럼 "결과 객체 하나"를 리턴하는 함수가
// 아니라 (feature, resolution) -> style을 매 피처마다 계산하는 switch문이라,
// extract-style.cjs처럼 그냥 실행 결과 하나를 뽑아낼 수 없다.
//
// 대신 이 스크립트는 OpenLayers API(ol.style.*, map2d)를 최소한으로 흉내 내는
// 스텁을 전역에 심어두고, source-layer × zoom × (해당 case가 분기에 쓰는 속성값)
// 조합을 총당해서 fnKaisStyle을 직접 호출한다. 실제 V-World가 이 함수를 어떻게
// 실행하는지 그대로 재현하는 방식이라 — switch 분기, s_level==zoom-1 불변식,
// 심지어 vl_rlroad_ctln_1118의 stroke 키 중복 버그(JS 객체 리터럴은 나중 키가
// 이긴다)까지 — 코드를 손으로 옮겨적을 때 생기는 실수 없이 원본 그대로 채집된다.
//
// 전제: 이 파일(vectorStyleTraffic.js)은 함수 선언과 var 선언만 있고 최상위에서
// 부작용 있는 코드를 실행하지 않는다 (extract-style.cjs와 동일한 전제).

/* eslint-disable @typescript-eslint/no-require-imports -- 격리된 CJS eval 샌드박스 스크립트 */
const fs = require("fs");
const path = require("path");

const inputPath = process.argv[2];
if (!inputPath) {
  console.error("사용법: node harvest.cjs <vectorStyleTraffic.js 경로>");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 1) OpenLayers 스텁 — 생성자에 넘긴 옵션 객체를 그대로 캡처만 한다(렌더링 없음).
// ---------------------------------------------------------------------------

function captured(kind, opts) {
  return Object.assign({ __kind: kind }, opts);
}

// eval(code) 안에서 fnKaisStyle이 자유 변수로 참조한다 — 정적 분석으로는 안 보인다.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const ol = {
  style: {
    Style: function (opts) {
      return captured("Style", opts);
    },
    Stroke: function (opts) {
      return captured("Stroke", opts);
    },
    Fill: function (opts) {
      return captured("Fill", opts);
    },
    Text: function (opts) {
      return captured("Text", opts);
    },
    Circle: function (opts) {
      return captured("Circle", opts);
    },
    Icon: function (opts) {
      return captured("Icon", opts);
    },
  },
  // offsetGeometry()가 참조하지만, 우리는 geometry: function(...) 콜백을 절대
  // 호출하지 않으므로(스타일 "선택" 로직만 채집하고 실제 렌더링은 안 함) 이
  // 스텁들이 실제로 실행될 일은 없다. 존재만 해서 참조 에러를 막는다.
  geom: {
    flat: { inflate: { inflateCoordinates: () => [] } },
    Polygon: function () {},
    LineString: function () {},
  },
  coordinate: { offsetCoords: (c) => c },
};

// map2d.getView().getZoom() — 매 probe 호출 전에 currentProbeZoom을 갱신한다.
// eval(code) 안에서 fnKaisStyle이 자유 변수로 참조한다 — 정적 분석으로는 안 보인다.
let currentProbeZoom = 0;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const map2d = {
  getView: () => ({ getZoom: () => currentProbeZoom }),
};

// ---------------------------------------------------------------------------
// 2) 원본 코드 eval — fnKaisStyle/getLabel/offsetGeometry가 이 스코프의
//    지역 함수로 들어온다(extract-style.cjs와 동일한 direct eval 패턴).
// ---------------------------------------------------------------------------

const code = fs.readFileSync(path.resolve(inputPath), "utf-8");
eval(code);

if (typeof fnKaisStyle !== "function") {
  console.error("fnKaisStyle을 찾지 못했습니다 — V-World 응답 형식이 바뀌었을 수 있습니다.");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 3) 가짜 feature — fnKaisStyle은 f.getProperties()만 읽는다(geometry는 우리가
//    호출하지 않는 geometry: function 콜백 안에서만 쓰인다).
// ---------------------------------------------------------------------------

const LB_NAME_K_SENTINEL = "__PROP_LB_NAME_K__";

function makeFeature(layerName, props) {
  const merged = Object.assign(
    { layer: layerName, lb_name_k: LB_NAME_K_SENTINEL },
    props,
  );
  return { getProperties: () => merged };
}

function probe(layerName, zoom, props) {
  currentProbeZoom = zoom;
  const feature = makeFeature(layerName, props);
  let result;
  try {
    result = fnKaisStyle(feature, /* resolution */ 1);
  } catch (err) {
    return { error: String((err && err.message) || err) };
  }
  return { value: result };
}

// ---------------------------------------------------------------------------
// 4) 소스 레이어 목록 + 각자 분기에 실제로 쓰는 속성값 후보.
//
//    vl_ex_nrail_l_1116, vl_rlroad_ctln_1118은 채집 대상에서 제외한다 — 두
//    case 모두 offsetGeometry(f, ±1.17*r)로 만드는 복선 표현(geometry: function
//    콜백)이 껴 있어 일반 채집으로는 못 담고, translate.ts에 정적 오버라이드로
//    하드코딩한다(원본 값을 읽어서 그대로 옮김 — 값 자체는 고정이라 채집이 굳이
//    필요 없다).
// ---------------------------------------------------------------------------

const S_LEVEL_RANGE = Array.from({ length: 21 }, (_, i) => i); // 0..20

// name(지하철 노선, 라벨/선) — 소스 코드의 case 문자열 그대로.
const SUBWAY_LINE_NAMES = [
  "서울1호선", "서울2호선", "서울3호선", "서울4호선", "서울5호선",
  "서울6호선", "서울7호선", "서울8호선", "서울9호선",
  "경강선", "경의중앙선", "경춘선", "공항철도", "수인분당선", "신분당선",
  "에버라인", "의정부경전철", "인천공항자기부상철도",
  "인천1호선", "인천2호선", "광주1호선",
  "대구1호선", "대구2호선", "대구3호선",
  "대전1호선",
  "부산1호선", "부산2호선", "부산3호선", "부산4호선", "부산경전철",
  "우이신설선", "동해선", "서해선", "김포골드라인", "신림선",
];

// line_name(지하철 역사 폴리곤) — subwa_a_1518 전용, 표기가 다르다.
const SUBWAY_LINE_NAMES_AREA = [
  "서울지하철1호선", "서울지하철2호선", "서울지하철3호선", "서울지하철4호선",
  "서울지하철5호선", "서울지하철6호선", "서울지하철7호선", "서울지하철8호선",
  "서울지하철9호선",
  "경강선", "경의중앙선", "경춘선", "공항철도", "수인분당선", "신분당선",
  "에버라인", "의정부경전철", "인천공항자기부상철도",
  "인천지하철1호선", "인천지하철2호선", "광주지하철1호선",
  "대구지하철1호선", "대구지하철2호선", "대구지하철3호선",
  "대전지하철1호선",
  "부산지하철1호선", "부산지하철2호선", "부산지하철3호선", "부산지하철4호선",
  "부산경전철",
  "우이신설선", "동해선", "서해선", "김포골드라인", "신림선",
];

const ARRFCKD_SE_CODES = [
  "PRF002", "PRF003", "PRF004", "PRF005", "PRF006", "PRF007", "PRF008",
  "PRF009", "PRF010", "PRF011", "PRF012", "PRF013", "PRF015", "PRF016",
];

const ZOOMS = Array.from({ length: 15 }, (_, i) => i + 6); // 6..20

// dimension: "none" | "s_level" | "name" | "line_name" | "arrfckd_se"
const SOURCE_LAYERS = [
  { id: "vl_ex_subwln_l_nm_1414", dimension: "name" },
  { id: "vl_ex_ssubwln_l_nm_1516", dimension: "name" },
  { id: "vl_ex_ssubwln_l_nm_1718", dimension: "name" },
  { id: "vl_ex_snexrd_l_nm_0816", dimension: "s_level" },
  { id: "vl_ex_hwrdcenl_l_nm_0818", dimension: "s_level" },
  { id: "vl_ex_cityhwrdcenl_l_nm_0818", dimension: "s_level" },
  { id: "vl_ex_subwa_a_1518", dimension: "line_name" },
  { id: "vl_ex_subwln_l_1214", dimension: "name" },
  { id: "vl_ex_ssubwln_l_1518", dimension: "name" },
  { id: "vl_ex_nsta_a_1316", dimension: "none" },
  { id: "vl_ex_nplatform_a_1116", dimension: "none" },
  { id: "vl_arwfc_1618", dimension: "none" },
  { id: "vl_ex_ntunl_a_1516", dimension: "none" },
  { id: "vl_ex_nbrdg_a_1516", dimension: "none" },
  { id: "vl_ex_npier_a_1516", dimension: "none" },
  { id: "vl_arrfc_1318", dimension: "arrfckd_se" },
  { id: "vl_ex_snr_a_1718", dimension: "none" },
  { id: "vl_ex_snexrd_l_0612", dimension: "s_level" },
  { id: "vl_ex_snnahw_l_0712", dimension: "s_level" },
  { id: "vl_ex_snmainrd_l_0712", dimension: "s_level" },
  { id: "vl_ex_lnexrd_a_1316", dimension: "none" },
  { id: "vl_ex_lnnahw_a_1316", dimension: "none" },
  { id: "vl_ex_lnmainrd_a_1316", dimension: "none" },
  { id: "vl_ex_lnrd_a_1316", dimension: "none" },
  { id: "vl_ex_snrd_l_1316", dimension: "s_level" },
  { id: "vl_ex_hwrdcenl_l_0612", dimension: "s_level" },
  { id: "vl_ex_cityhwrdcenl_l_0712", dimension: "s_level" },
  { id: "vl_ex_nardcenl_l_0713", dimension: "s_level" },
  { id: "vl_ex_localrdcenl_l_0713", dimension: "s_level" },
  { id: "vl_ex_mainrdcenl_l_0913", dimension: "s_level" },
  { id: "vl_ex_hwrda_a_1318", dimension: "none" },
  { id: "vl_ex_cityhwrda_a_1318", dimension: "none" },
  { id: "vl_ex_narda_a_1418", dimension: "none" },
  { id: "vl_ex_localrda_a_1418", dimension: "none" },
  { id: "vl_ex_mainrd_a_1418", dimension: "none" },
  { id: "vl_rodway_ctln_1214", dimension: "none" },
  { id: "vl_rodway_bndry_1518", dimension: "none" },
];

function dimensionCandidates(dimension) {
  switch (dimension) {
    case "s_level":
      return S_LEVEL_RANGE.map((v) => ({ s_level: String(v) }));
    case "name":
      return SUBWAY_LINE_NAMES.map((v) => ({ name: v }));
    case "line_name":
      return SUBWAY_LINE_NAMES_AREA.map((v) => ({ line_name: v }));
    case "arrfckd_se":
      return ARRFCKD_SE_CODES.map((v) => ({ arrfckd_se: v }));
    case "none":
    default:
      return [{}];
  }
}

// ---------------------------------------------------------------------------
// 5) 전수 조합 채집.
// ---------------------------------------------------------------------------

const hits = [];
const errors = [];

for (const { id: sourceLayer, dimension } of SOURCE_LAYERS) {
  const candidates = dimensionCandidates(dimension);
  for (const zoom of ZOOMS) {
    for (const attrs of candidates) {
      const { value, error } = probe(sourceLayer, zoom, attrs);
      if (error) {
        errors.push({ sourceLayer, zoom, attrs, error });
        continue;
      }
      if (value === null || value === undefined) continue;
      hits.push({ sourceLayer, zoom, dimension, attrs, result: value });
    }
  }
}

if (errors.length > 0) {
  console.error(`[harvest] ${errors.length}건 probe 중 예외 발생 (일부만 표시):`);
  for (const e of errors.slice(0, 10)) {
    console.error(`  ${e.sourceLayer} zoom=${e.zoom} ${JSON.stringify(e.attrs)}: ${e.error}`);
  }
}

process.stdout.write(JSON.stringify({ hits, errorCount: errors.length }));
