import type { KmaBase } from "@/lib/kma/base-time";

/**
 * 기상청 단기예보 조회서비스 호출기.
 *
 * `tools/data-builder/lib/data-go-kr.ts`에 비슷한 에러코드표가 있지만 재사용하지 않는다 —
 * 그쪽은 빌드타임 Node 스크립트 전용이고, 응답 봉투도 다르다(KMA는 `{response:{header,body}}`로
 * 한 겹 더 감싸는 반면 표준데이터 API는 header/body가 최상위다).
 */

const KMA_BASE_URL =
  "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0";

export const KMA_API_KEY = process.env.DATA_GO_KR_WEATHER_KEY ?? "";

export type KmaOperation =
  | "getUltraSrtNcst"
  | "getUltraSrtFcst"
  | "getVilageFcst";

const KMA_ERROR_MESSAGES: Record<string, string> = {
  "01": "APPLICATION_ERROR (어플리케이션 에러)",
  "02": "DB_ERROR (데이터베이스 에러)",
  "03": "NODATA_ERROR (데이터없음)",
  "04": "HTTP_ERROR",
  "05": "SERVICETIME_OUT (서비스 연결실패)",
  "10": "INVALID_REQUEST_PARAMETER_ERROR (잘못된 요청 파라메터)",
  "11": "NO_MANDATORY_REQUEST_PARAMETERS_ERROR (필수 파라메터 없음)",
  "12": "NO_OPENAPI_SERVICE_ERROR (없거나 폐기된 서비스)",
  "20": "SERVICE_ACCESS_DENIED_ERROR (서비스 접근거부)",
  "21": "TEMPORARILY_DISABLE_THE_SERVICEKEY_ERROR (일시적으로 사용 불가한 키)",
  "22": "LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR (일일 요청 제한 초과)",
  "30": "SERVICE_KEY_IS_NOT_REGISTERED_ERROR (등록되지 않은 서비스키)",
  "31": "DEADLINE_HAS_EXPIRED_ERROR (기한만료된 서비스키)",
  "32": "UNREGISTERED_IP_ERROR (등록되지 않은 IP)",
  "33": "UNSIGNED_CALL_ERROR (서명되지 않은 호출)",
  "99": "UNKNOWN_ERROR (기타에러)",
};

/** 실황(obsrValue)과 예보(fcstValue)를 한 타입으로 다룬다. */
export interface KmaItem {
  category: string;
  obsrValue?: string;
  fcstValue?: string;
  fcstDate?: string;
  fcstTime?: string;
  baseDate?: string;
  baseTime?: string;
}

export class KmaError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "KmaError";
  }
}

/* ------------------------------------------------------------------ *
 * 캐시
 *
 * 상위 API가 개발계정 기준 10,000건/일이라 5km 격자 단위로 응답을 재사용한다.
 * HTTP Cache-Control은 쓰지 않는다 — `.claude/plans/remove-http-cache.md`가 이
 * 저장소의 HTTP 캐시를 의도적으로 전부 걷어냈고, 여기서 필요한 건 브라우저 캐시가
 * 아니라 상위 쿼터 보호이기 때문이다.
 * ------------------------------------------------------------------ */

interface CacheEntry {
  items: KmaItem[];
  /** null이면 만료 없음(예보 2종 — base stamp가 곧 버전이라 내용이 안 바뀐다). */
  expiresAt: number | null;
}

const CACHE_MAX_ENTRIES = 200;

/**
 * 초단기실황만 TTL이 필요하다 — 같은 base 시각(HH00) 안에서도 10분마다 최신 관측으로
 * 갱신되기 때문에 base stamp만으로는 새 값을 못 받는다. 예보 2종은 base stamp가 바뀌기
 * 전까지 내용이 고정이라 만료가 없다.
 */
const NCST_TTL_MS = 10 * 60 * 1000;

const cache = new Map<string, CacheEntry>();

function readCache(key: string): KmaItem[] | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expiresAt != null && hit.expiresAt < Date.now()) {
    cache.delete(key);
    return null;
  }
  // Map은 삽입 순서를 유지하므로, 다시 넣어 LRU의 "최근 사용"으로 올린다.
  cache.delete(key);
  cache.set(key, hit);
  return hit.items;
}

function writeCache(key: string, items: KmaItem[], ttlMs: number | null): void {
  cache.set(key, {
    items,
    expiresAt: ttlMs == null ? null : Date.now() + ttlMs,
  });
  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/* ------------------------------------------------------------------ */

interface KmaEnvelope {
  response?: {
    header?: { resultCode?: string; resultMsg?: string };
    body?: { items?: { item?: KmaItem[] } | "" };
  };
}

/** items는 정상 응답에서도 빈 문자열("")로 올 수 있다. */
function extractItems(body: KmaEnvelope["response"]): KmaItem[] {
  const items = body?.body?.items;
  if (!items || typeof items === "string") return [];
  return items.item ?? [];
}

export async function fetchKma(
  operation: KmaOperation,
  { nx, ny }: { nx: number; ny: number },
  { baseDate, baseTime }: KmaBase,
): Promise<KmaItem[]> {
  if (!KMA_API_KEY) {
    throw new KmaError("NO_KEY", "DATA_GO_KR_WEATHER_KEY가 설정되지 않았습니다.");
  }

  const cacheKey = `${operation}:${nx}:${ny}:${baseDate}${baseTime}`;
  const cached = readCache(cacheKey);
  if (cached) return cached;

  const params = new URLSearchParams({
    serviceKey: KMA_API_KEY,
    pageNo: "1",
    // 단기예보는 5일치가 1052건이라 넉넉히 잡는다(실측). 부족하면 조용히 잘린다.
    numOfRows: "1000",
    dataType: "JSON",
    base_date: baseDate,
    base_time: baseTime,
    nx: String(nx),
    ny: String(ny),
  });

  const res = await fetch(`${KMA_BASE_URL}/${operation}?${params}`);
  const text = await res.text();

  // 게이트웨이 단계 에러(잘못된 키, 미등록 IP 등)는 dataType=JSON이어도 XML로 온다.
  if (text.trimStart().startsWith("<")) {
    const code = /<returnReasonCode>([^<]*)</.exec(text)?.[1] ?? "XML";
    const msg =
      /<returnAuthMsg>([^<]*)</.exec(text)?.[1] ?? "XML 형식의 오류 응답";
    throw new KmaError(code, KMA_ERROR_MESSAGES[code] ?? msg);
  }

  let envelope: KmaEnvelope;
  try {
    envelope = JSON.parse(text);
  } catch {
    throw new KmaError("PARSE", "기상청 응답을 해석하지 못했습니다.");
  }

  const header = envelope.response?.header;
  // resultCode는 "0"으로도 "00"으로도 온다(문서 표와 예시 응답이 서로 다르다).
  const code = header?.resultCode ?? "99";
  if (Number(code) !== 0) {
    const padded = code.padStart(2, "0");
    throw new KmaError(
      padded,
      KMA_ERROR_MESSAGES[padded] ?? header?.resultMsg ?? "알 수 없는 오류",
    );
  }

  const items = extractItems(envelope.response);
  writeCache(
    cacheKey,
    items,
    operation === "getUltraSrtNcst" ? NCST_TTL_MS : null,
  );
  return items;
}
