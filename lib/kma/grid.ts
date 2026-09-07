/**
 * 위경도 → 기상청 단기예보 격자(nx, ny) 변환 (Lambert Conformal Conic).
 *
 * ⚠️ XO/YO는 43/136이다. 활용가이드 docx의 C 예제는 `map.xo = 210 / map.grid`,
 * `map.yo = 675 / map.grid` 즉 **42/135**로 적혀 있지만 그건 0-based 내부 좌표이고,
 * 예제의 map_conv()가 뒤에서 1을 더해 쓴다. 그 값을 아래 표준 공식에 그대로 넣으면
 * 전 지점이 대각선으로 한 칸씩 어긋난다.
 *
 * 공식 배포 자료인 `docs/기상청41_.../..._격자_위경도(2607).xlsx`의 실제 행으로
 * 두 조합을 모두 돌려 검증했다(43/136만 4/4 일치):
 *
 *   서울특별시            126.980008, 37.563569 → 60, 127
 *   경기도 수원시장안구    127.012222, 37.301011 → 60, 121
 *   수원시장안구 조원1동   127.018497, 37.298986 → 61, 121
 *   충청북도 충주시 살미면 127.966600, 36.902400 → 77, 113
 *
 * 격자 범위는 NX=149, NY=253이며 남한만 제공한다(북한·국외 없음).
 */

const RE = 6371.00877; // 지구 반경(km)
const GRID = 5.0; // 격자 간격(km)
const SLAT1 = 30.0; // 투영 위도 1(degree)
const SLAT2 = 60.0; // 투영 위도 2(degree)
const OLON = 126.0; // 기준점 경도(degree)
const OLAT = 38.0; // 기준점 위도(degree)
const XO = 43; // 기준점 X좌표(격자)
const YO = 136; // 기준점 Y좌표(격자)

export const KMA_GRID_NX = 149;
export const KMA_GRID_NY = 253;

const DEG_TO_RAD = Math.PI / 180.0;

// 투영 상수는 입력과 무관하게 고정이라 모듈 로드 시 한 번만 계산한다.
const re = RE / GRID;
const slat1 = SLAT1 * DEG_TO_RAD;
const slat2 = SLAT2 * DEG_TO_RAD;
const olon = OLON * DEG_TO_RAD;
const olat = OLAT * DEG_TO_RAD;

const sn =
  Math.log(Math.cos(slat1) / Math.cos(slat2)) /
  Math.log(
    Math.tan(Math.PI * 0.25 + slat2 * 0.5) /
      Math.tan(Math.PI * 0.25 + slat1 * 0.5),
  );
const sf =
  (Math.tan(Math.PI * 0.25 + slat1 * 0.5) ** sn * Math.cos(slat1)) / sn;
const ro = (re * sf) / Math.tan(Math.PI * 0.25 + olat * 0.5) ** sn;

export interface KmaGrid {
  nx: number;
  ny: number;
}

export function toKmaGrid(lng: number, lat: number): KmaGrid {
  const ra = (re * sf) / Math.tan(Math.PI * 0.25 + lat * DEG_TO_RAD * 0.5) ** sn;

  let theta = lng * DEG_TO_RAD - olon;
  if (theta > Math.PI) theta -= 2.0 * Math.PI;
  if (theta < -Math.PI) theta += 2.0 * Math.PI;
  theta *= sn;

  return {
    nx: Math.floor(ra * Math.sin(theta) + XO + 0.5),
    ny: Math.floor(ro - ra * Math.cos(theta) + YO + 0.5),
  };
}

/** 격자가 남한 예보 범위 안인지 — 밖이면 기상청이 데이터를 주지 않는다. */
export function isInKmaGrid({ nx, ny }: KmaGrid): boolean {
  return nx >= 1 && nx <= KMA_GRID_NX && ny >= 1 && ny <= KMA_GRID_NY;
}
