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

/** 소스레이어가 노선명을 담는 속성 — 선/라벨은 name, 역사 폴리곤은 line_name. */
export type SubwayNameProperty = "name" | "line_name";

function valueOf(line: SubwayLine, property: SubwayNameProperty): string {
  return property === "name" ? line.name : line.areaName;
}

/**
 * 노선명 → 노선색. 표에 없는 값(V-World가 새 노선을 추가한 경우)은 흰색으로
 * 떨어진다 — 원본과 같은 폴백이라, 못 보던 노선이 보이면 표를 갱신하면 된다.
 */
export function subwayColorExpression(
  property: SubwayNameProperty,
): ExpressionSpecification {
  return [
    "match",
    ["get", property],
    ...SUBWAY_LINES.flatMap(
      (line) => [valueOf(line, property), line.color] as [string, string],
    ),
    "#ffffff",
  ] as unknown as ExpressionSpecification;
}

/** 표에 있는 노선만 그린다 — 색 폴백(흰색)이 실제로 렌더되지 않도록. */
export function subwayNameFilter(
  property: SubwayNameProperty,
): FilterSpecification {
  return [
    "in",
    ["get", property],
    ["literal", SUBWAY_LINES.map((line) => valueOf(line, property))],
  ];
}
