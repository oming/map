import type { ExpressionSpecification, FilterSpecification } from "maplibre-gl";

/**
 * V-World traffic 벡터 타일의 지하철 노선 35개 — 노선명과 노선색.
 *
 * 값은 V-World 원본 스타일(vectorStyleTraffic의 fnKaisStyle)이 노선마다 쓰는
 * 색을 그대로 옮긴 것이다. 노선별로 다른 건 **색뿐**이고 폭·폰트 크기 등 나머지는
 * 전부 동일해서, 노선마다 레이어를 만들지 않고 match 표현식 하나로 처리한다.
 *
 * 같은 노선을 소스레이어마다 다른 속성/표기로 부른다:
 * - 선(vl_ex_subwln_l_1214 등)과 라벨은 `name` 속성에 "서울1호선"
 * - 역사 폴리곤(vl_ex_subwa_a_1518)은 `line_name` 속성에 "서울지하철1호선"
 * 수도권 외 노선은 두 표기가 같지만, 표를 하나로 유지하려고 항상 둘 다 적는다.
 */
interface SubwayLine {
  /** 선/라벨 소스레이어의 `name` 속성 값 */
  name: string;
  /** 역사 폴리곤(vl_ex_subwa_a_1518)의 `line_name` 속성 값 */
  areaName: string;
  color: string;
}

export const SUBWAY_LINES: readonly SubwayLine[] = [
  { name: "서울1호선", areaName: "서울지하철1호선", color: "#0052a4" },
  { name: "서울2호선", areaName: "서울지하철2호선", color: "#00a84d" },
  { name: "서울3호선", areaName: "서울지하철3호선", color: "#ef7c1c" },
  { name: "서울4호선", areaName: "서울지하철4호선", color: "#00a4e3" },
  { name: "서울5호선", areaName: "서울지하철5호선", color: "#996cac" },
  { name: "서울6호선", areaName: "서울지하철6호선", color: "#cd7c2f" },
  { name: "서울7호선", areaName: "서울지하철7호선", color: "#747f00" },
  { name: "서울8호선", areaName: "서울지하철8호선", color: "#e6106b" },
  { name: "서울9호선", areaName: "서울지하철9호선", color: "#bdb092" },
  { name: "경강선", areaName: "경강선", color: "#005bac" },
  { name: "경의중앙선", areaName: "경의중앙선", color: "#77c4a3" },
  { name: "경춘선", areaName: "경춘선", color: "#0c8e72" },
  { name: "공항철도", areaName: "공항철도", color: "#0090d2" },
  { name: "수인분당선", areaName: "수인분당선", color: "#fabe00" },
  { name: "신분당선", areaName: "신분당선", color: "#d4003b" },
  { name: "에버라인", areaName: "에버라인", color: "#5cb531" },
  { name: "의정부경전철", areaName: "의정부경전철", color: "#f8b100" },
  {
    name: "인천공항자기부상철도",
    areaName: "인천공항자기부상철도",
    color: "#ffcd12",
  },
  { name: "인천1호선", areaName: "인천지하철1호선", color: "#97bbdf" },
  { name: "인천2호선", areaName: "인천지하철2호선", color: "#f39800" },
  { name: "광주1호선", areaName: "광주지하철1호선", color: "#009088" },
  { name: "대구1호선", areaName: "대구지하철1호선", color: "#d93f5c" },
  { name: "대구2호선", areaName: "대구지하철2호선", color: "#00aa80" },
  { name: "대구3호선", areaName: "대구지하철3호선", color: "#ffb100" },
  { name: "대전1호선", areaName: "대전지하철1호선", color: "#007448" },
  { name: "부산1호선", areaName: "부산지하철1호선", color: "#f06a00" },
  { name: "부산2호선", areaName: "부산지하철2호선", color: "#81bf48" },
  { name: "부산3호선", areaName: "부산지하철3호선", color: "#bb8c00" },
  { name: "부산4호선", areaName: "부산지하철4호선", color: "#217dcb" },
  { name: "부산경전철", areaName: "부산경전철", color: "#8652a1" },
  { name: "우이신설선", areaName: "우이신설선", color: "#b0ce18" },
  { name: "동해선", areaName: "동해선", color: "#003da5" },
  { name: "서해선", areaName: "서해선", color: "#81a914" },
  { name: "김포골드라인", areaName: "김포골드라인", color: "#a17800" },
  { name: "신림선", areaName: "신림선", color: "#6789ca" },
];

/**
 * 어느 속성에서 어느 표기를 읽을지. **속성 이름만으로는 표기를 알 수 없다** — 실측 결과
 * 같은 `line_name` 속성이 소스레이어마다 다른 표기를 담고 있다(같은 타일, 같은 역):
 *
 *   vl_ex_subwa_a_1518    (역사 폴리곤) line_name = "서울지하철5호선"  ← 긴 표기
 *   vl_ex_subwsta_l_nm_*  (역명 라벨)   line_name = "서울5호선"        ← 짧은 표기
 *
 * 그래서 속성과 표기를 따로 받는다. 둘을 묶어서 추론하면 역명 라벨이 표와 하나도
 * 안 맞아 전부 폴백 색으로 떨어진다.
 */
export interface SubwayNameRef {
  property: "name" | "line_name";
  form: "short" | "long";
}

/** 선·노선명 라벨: name 속성에 짧은 표기. */
export const SUBWAY_LINE_REF: SubwayNameRef = {
  property: "name",
  form: "short",
};
/** 역사 구내 폴리곤: line_name 속성에 긴 표기. */
export const SUBWAY_STATION_AREA_REF: SubwayNameRef = {
  property: "line_name",
  form: "long",
};
/** 역명 라벨: line_name 속성인데 짧은 표기다(위 주석 참고). */
export const SUBWAY_STATION_LABEL_REF: SubwayNameRef = {
  property: "line_name",
  form: "short",
};

function valueOf(line: SubwayLine, ref: SubwayNameRef): string {
  return ref.form === "short" ? line.name : line.areaName;
}

/**
 * 표에 없는 노선의 폴백 색. **흰색을 쓰면 안 된다** — 역명 라벨은 흰 글씨 + 노선색
 * halo라서, 폴백이 흰색이면 흰 글씨에 흰 halo가 되어 화면에서 통째로 사라진다
 * (실제로 그렇게 났었다). 못 보던 노선은 눈에 띄되 읽히도록 중립 회색으로 떨어뜨린다.
 */
const SUBWAY_FALLBACK_COLOR = "#4b5563";

/** 노선명 → 노선색. 표에 없는 값(V-World가 새 노선을 추가한 경우)은 중립 회색. */
export function subwayColorExpression(
  ref: SubwayNameRef,
): ExpressionSpecification {
  return [
    "match",
    ["get", ref.property],
    ...SUBWAY_LINES.flatMap(
      (line) => [valueOf(line, ref), line.color] as [string, string],
    ),
    SUBWAY_FALLBACK_COLOR,
  ] as unknown as ExpressionSpecification;
}

/** 표에 있는 노선만 그린다 — 선·폴리곤은 색이 곧 노선 식별자라 폴백을 렌더하지 않는다. */
export function subwayNameFilter(ref: SubwayNameRef): FilterSpecification {
  return [
    "in",
    ["get", ref.property],
    ["literal", SUBWAY_LINES.map((line) => valueOf(line, ref))],
  ];
}
