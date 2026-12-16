/**
 * 앱 아이콘(app/icon.tsx, app/apple-icon.tsx)과 OG 이미지(app/opengraph-image.tsx)가
 * 공유하는 브랜드 마크 + OG 팔레트.
 *
 * v2: 완전한 원형 헤드 + 원과 수학적으로 접하는(tangent) 꼬리로 다시 그린 지도 마커
 * 실루엣. 이전 버전(육각형 6조각 + 아래 2조각 꼭짓점만 늘린 변형)은 위쪽이 여전히
 * 각져 보인다는 피드백으로 교체했다. QWER 4색 정체성은 유지하되 배치는 원 안에서
 * 새로 설계했다 — 더 이상 qwer.dev 원본 로고의 좌표를 그대로 쓰지 않는다.
 *
 * 후보 비교 아티팩트: https://claude.ai/artifact/UacbrasFFcYJLt5PsjHexe#page-map
 * (실루엣 A=6조각 정통 배치 / B=4조각 단순 배치, 중앙 포인트 도트/링/타겟 글리프 3종 비교)
 * 채택: B안(4조각) + 흰 도트. 나머지 조합도 아래에 전부 남겨뒀다 —
 * 맨 아래 `ACTIVE_WEDGES` / `ActiveCenter` 두 줄만 바꾸면 언제든 다른 조합으로 전환 가능.
 *
 * `_og` 디렉터리는 언더스코어 프리픽스라 라우트로 잡히지 않는다(Next private folder).
 */

// ---- 실루엣 지오메트리: 원(head, cx=256 cy=210 r=148) + 접선 꼬리(tail, tip=256,486) ----
// 꼬리 접점(tangent point)은 원 중심에서 tip까지 거리 D=276, theta=acos(148/276)≈57.57°일 때
// 원 위 각도 90°∓theta(6시 방향 기준 좌우 대칭)에 위치한다 — 이 두 점과 원 나머지 둘레를
// 이으면 이음매 없이 매끈하게 뾰족한 핀 실루엣이 된다.
const CX = 256;
const CY = 210;
const R = 148;
const TIP = "256.00,486.00";

/** 원 둘레 위 기준점들 — 각도는 SVG 좌표계(0°=3시, 시계방향) 기준. 6조각/4조각 배치가 공유한다. */
const POINT = {
  deg270: "256.00,62.00", // 12시(top)
  deg330: "384.17,136.00",
  deg0: "404.00,210.00", // 3시
  deg150: "127.83,284.00",
  deg180: "108.00,210.00", // 9시
  deg210: "127.83,136.00",
} as const;

/** 꼬리 접점 — 각각 30°/150° 근처(정확히는 ≈32.43°, ≈147.57°)라 6조각 배치의 F3/F4 조각을 살짝 잘라먹는다. */
const TANGENT_RIGHT = "380.92,289.36";
const TANGENT_LEFT = "131.08,289.36";

const CENTER = `${CX}.00,${CY}.00`;

/** viewBox — 마크를 정사각형 안에 가운데 맞춘다(FILL_RATIO만큼만 채우고 나머지는 여백). */
const HEAD_TOP_Y = 62;
const FILL_RATIO = 0.86;
const VIEW_CY = (HEAD_TOP_Y + 486) / 2;
const VIEW = (486 - HEAD_TOP_Y) / FILL_RATIO;
const VIEW_BOX = `${CX - VIEW / 2} ${VIEW_CY - VIEW / 2} ${VIEW} ${VIEW}`;

/** qwer.dev OG(apps/web/app/og/route.tsx)와 동일한 팔레트 — 형제 앱과 결을 맞춘다. */
export const OG_BG = "#f8fafc"; // slate-50
export const OG_FG = "#0f172a"; // slate-900
export const OG_MUTED = "#475569"; // slate-600
export const OG_INK = "#111113"; // CI Ink — 워드마크의 서비스 이름
export const OG_GRAY = "#8c8c8c"; // CI Gray — 워드마크의 .qwer.dev
export const OG_GRID = "rgba(99,102,241,0.15)"; // indigo-500 15%
export const OG_DOT = "rgba(99,102,241,0.2)"; // indigo-500 20%

/** qwer.dev CI 색(밝은 배경용). 규격: https://claude.ai/artifact/UacbrasFFcYJLt5PsjHexe#page-ci */
const CI = {
  yellow: "#f4c028",
  green: "#2e9d52",
  teal: "#14897d",
  berry: "#b0185c",
  red: "#e03c31",
  orange: "#f2871e",
};

interface Wedge {
  d: string;
  fill: string;
  strokeWidth?: number;
}

/** A안 — 원본 6조각 색 배치(4색 + 꼬리 2색) 그대로 원형화. */
export const WEDGES_6_CLASSIC: Wedge[] = [
  {
    d: `M ${CENTER} L ${POINT.deg270} A ${R} ${R} 0 0 1 ${POINT.deg330} Z`,
    fill: CI.yellow,
  },
  {
    d: `M ${CENTER} L ${POINT.deg330} A ${R} ${R} 0 0 1 ${POINT.deg0} Z`,
    fill: CI.green,
  },
  {
    d: `M ${CENTER} L ${POINT.deg0} A ${R} ${R} 0 0 1 ${TANGENT_RIGHT} L ${TIP} Z`,
    fill: CI.teal, // 꼬리 오른쪽
  },
  {
    d: `M ${CENTER} L ${TIP} L ${TANGENT_LEFT} A ${R} ${R} 0 0 1 ${POINT.deg150} Z`,
    fill: CI.berry, // 꼬리 왼쪽
  },
  {
    d: `M ${CENTER} L ${POINT.deg150} A ${R} ${R} 0 0 1 ${POINT.deg210} Z`,
    fill: CI.red,
  },
  {
    d: `M ${CENTER} L ${POINT.deg210} A ${R} ${R} 0 0 1 ${POINT.deg270} Z`,
    fill: CI.orange,
  },
];

/**
 * B안 — QWER 4색만 90°씩 균등 배치(teal/magenta 제거). 작은 파비콘 크기에서 더 또렷하다.
 * qwer.dev 심볼처럼 조각 사이에 간격 12를 둔다: 조각을 가운데 십자에서 10씩 떼고 바깥 윤곽을
 * 4씩 줄인 뒤(반지름 144), 두께 8의 둥근 선으로 다시 채운다. 겉모양은 위 실루엣과 같다.
 */
export const WEDGES_4_BOLD: Wedge[] = [
  {
    d: "M 266.00,200.00 L 266.00,66.35 A 144 144 0 0 1 399.65,200.00 Z",
    fill: CI.green, // 위 오른쪽
    strokeWidth: 8,
  },
  {
    d: "M 266.00,220.00 L 399.65,220.00 A 144 144 0 0 1 377.54,287.22 L 266.00,462.80 Z",
    fill: CI.yellow, // 아래 오른쪽 + 꼬리 오른쪽
    strokeWidth: 8,
  },
  {
    d: "M 246.00,220.00 L 112.35,220.00 A 144 144 0 0 0 134.46,287.22 L 246.00,462.80 Z",
    fill: CI.orange, // 아래 왼쪽 + 꼬리 왼쪽
    strokeWidth: 8,
  },
  {
    d: "M 246.00,200.00 L 246.00,66.35 A 144 144 0 0 0 112.35,200.00 Z",
    fill: CI.red, // 위 왼쪽
    strokeWidth: 8,
  },
];

/** 중앙 포인트 도트 — 채택안(B-1). */
export function CenterDot() {
  return <circle cx={CX} cy={CY} r={24} fill="#ffffff" />;
}

/** 중앙 포인트 링(도넛) — 속이 비어 QWER 색이 비쳐 보인다. */
export function CenterRing() {
  return (
    <circle cx={CX} cy={CY} r={30} fill="none" stroke="#ffffff" strokeWidth={13} />
  );
}

/**
 * 중앙 포인트 위치 글리프(타겟/십자선) — "지도 위 한 점" 성격을 직접 드러낸다.
 * Fragment(`<>...</>`)가 아니라 엘리먼트 배열을 반환한다 — Satori(next/og)는 svg 자식으로
 * Fragment가 오면 태그 이름을 문자열화하려다 "Cannot convert a Symbol value to a string"로
 * 죽는다(실측 확인). 배열은 React children으로 정상 처리된다.
 */
export function CenterTargetGlyph() {
  return [
    <circle key="ring" cx={CX} cy={CY} r={22} fill="none" stroke="#ffffff" strokeWidth={6} />,
    <circle key="dot" cx={CX} cy={CY} r={5} fill="#ffffff" />,
    <line key="top" x1={CX} y1={CY - 34} x2={CX} y2={CY - 46} stroke="#ffffff" strokeWidth={6} strokeLinecap="round" />,
    <line key="bottom" x1={CX} y1={CY + 34} x2={CX} y2={CY + 46} stroke="#ffffff" strokeWidth={6} strokeLinecap="round" />,
    <line key="left" x1={CX - 34} y1={CY} x2={CX - 46} y2={CY} stroke="#ffffff" strokeWidth={6} strokeLinecap="round" />,
    <line key="right" x1={CX + 34} y1={CY} x2={CX + 46} y2={CY} stroke="#ffffff" strokeWidth={6} strokeLinecap="round" />,
  ];
}

/** 조합 전환 지점 — 다른 후보로 바꾸려면 이 두 줄만 수정하면 된다.
 *  실루엣: WEDGES_6_CLASSIC | WEDGES_4_BOLD
 *  중앙 포인트: CenterDot | CenterRing | CenterTargetGlyph
 *  ⚠️ 반드시 함수 호출(`ActiveCenter()`)로 svg 자식에 끼워 넣는다 — `<ActiveCenter />`처럼
 *  커스텀 컴포넌트를 svg 트리 안 자식으로 직접 쓰면 Satori가 그 서브트리를 통째로 못 읽고
 *  전체 아이콘이 빈 화면으로 나온다(실측 확인, wedge map()이 만드는 순수 엘리먼트 배열은 문제없음). */
const ACTIVE_WEDGES = WEDGES_4_BOLD;
const ActiveCenter = CenterDot;

export function QwerPinMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox={VIEW_BOX} fill="none">
      {ACTIVE_WEDGES.map((wedge) => (
        <path
          key={wedge.fill}
          d={wedge.d}
          fill={wedge.fill}
          stroke={wedge.fill}
          strokeWidth={wedge.strokeWidth ?? 0}
          strokeLinejoin="round"
        />
      ))}
      {ActiveCenter()}
    </svg>
  );
}
