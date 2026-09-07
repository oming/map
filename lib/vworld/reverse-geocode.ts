import {
  VWORLD_API_KEY,
  VWORLD_DOMAIN,
  getVWorldReverseGeocodeUrl,
} from "@/lib/vworld/config";

export interface ReverseGeocodeResult {
  /** "경기도 수원시 장안구" — parts를 공백으로 이은 값 */
  label: string;
  /** 시도 / 시군구 / 읍면동 최대 3토큰 */
  parts: string[];
}

/**
 * V-World getAddress 응답의 structure 블록. 실측으로 확인한 필드만 적었다.
 *
 * ⚠️ `type=parcel` 응답에서 **level3은 항상 빈 문자열**이다(도로명(type=road) 응답에만
 * 채워진다). 그래서 "읍면동"을 level3에서 읽으면 안 되고 level4L(법정동/읍면)을 써야 한다.
 * parcel을 쓰는 이유는 산간처럼 도로명주소가 아예 없는 지점에서도 응답이 오기 때문이다
 * (실측: 충주 살미면 산악 좌표는 road 결과가 없고 parcel만 온다).
 */
interface VWorldAddressStructure {
  level1?: string;
  level2?: string;
  level4L?: string;
}

interface VWorldReverseGeocodeResponse {
  response?: {
    status?: "OK" | "NOT_FOUND" | "ERROR";
    error?: { code?: string; text?: string };
    result?: { structure?: VWorldAddressStructure }[];
  };
}

/**
 * level1 + level2 + level4L을 이어 붙인 뒤 앞 3토큰만 취한다.
 *
 * level2가 "수원시 장안구"처럼 2토큰으로 오는 경우를 자동으로 흡수하는 게 핵심이다 —
 * 시도/시군구/읍면동을 각각 한 칸씩 배정하면 수원 같은 특례시에서 "경기도 수원시 조원동"이
 * 되어 구가 사라진다. 실측 검증:
 *
 *   경기도 / "수원시 장안구" / 조원동  → 경기도 수원시 장안구
 *   충청북도 / 충주시 / 살미면        → 충청북도 충주시 살미면
 *   서울특별시 / 중구 / 태평로1가     → 서울특별시 중구 태평로1가
 *   세종특별자치시 / "" / 보람동      → 세종특별자치시 보람동   (2토큰, 시군구 없음)
 */
function toParts(structure: VWorldAddressStructure): string[] {
  return [structure.level1, structure.level2, structure.level4L]
    .filter(Boolean)
    .join(" ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3);
}

/**
 * 좌표 → 행정구역명. 바다·국외처럼 주소가 없는 지점(NOT_FOUND)과 호출 실패는 모두
 * null로 돌려준다 — 지도 이동마다 호출되는 경로라 여기서 throw하면 날씨까지 같이 죽는다.
 */
export async function reverseGeocode(
  lng: number,
  lat: number,
): Promise<ReverseGeocodeResult | null> {
  if (!VWORLD_API_KEY) {
    console.warn("[reverse-geocode] NEXT_PUBLIC_VWORLD_API_KEY가 설정되지 않았습니다.");
    return null;
  }

  const params = new URLSearchParams({
    service: "address",
    request: "getAddress",
    version: "2.0",
    crs: "EPSG:4326",
    point: `${lng},${lat}`,
    format: "json",
    type: "parcel",
    key: VWORLD_API_KEY,
    ...(VWORLD_DOMAIN ? { domain: VWORLD_DOMAIN } : {}),
  });

  let body: VWorldReverseGeocodeResponse;
  try {
    const res = await fetch(`${getVWorldReverseGeocodeUrl()}?${params}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = await res.json();
  } catch (err) {
    console.error("[reverse-geocode] 요청 실패:", err);
    return null;
  }

  const status = body.response?.status;
  if (status !== "OK") {
    // NOT_FOUND(바다·국외)는 정상적인 결과라 로그를 남기지 않는다.
    if (status === "ERROR") {
      console.error("[reverse-geocode] vworld error:", body.response?.error);
    }
    return null;
  }

  const structure = body.response?.result?.[0]?.structure;
  if (!structure) return null;

  const parts = toParts(structure);
  if (parts.length === 0) return null;

  return { label: parts.join(" "), parts };
}
