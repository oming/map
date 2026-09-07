import { unstable_cache } from "next/cache";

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
 *
 * **왜 `unstable_cache`인가** (16에서 `use cache`로 대체됐다는 딱지가 붙어 있지만
 * 지금은 이게 맞다 — 다음 사람이 "고치지" 않도록 근거를 남긴다):
 *
 *   1. `fetch`에 `next: { revalidate }`를 거는 방식은 **못 쓴다.** Next는 HTTP 200만
 *      캐시하는데(`next/dist/server/lib/patch-fetch.js`), 이 API들은 실패를 200 + 정상
 *      본문으로 준다(`22 일일 제한 초과`, `03 NODATA`). 에러가 그대로 캐시에 눌러앉는다.
 *   2. `use cache`는 `cacheComponents: true`가 필요한 대규모 마이그레이션인 데다
 *      **기본이 in-memory**라(영속 캐시는 `use cache: remote`) 인스턴스를 넘지 못한다.
 *      모듈 레벨 Map을 쓰던 예전과 같은 한계다.
 *   3. `unstable_cache`는 "across requests and deployments" 영속 캐시이고, 감싼 함수가
 *      **throw하면 아무것도 캐시하지 않는다.** 그래서 `callKma`가 에러 코드마다 던지는
 *      지금 구조가 그대로 "검증된 응답만 캐시"가 된다.
 *
 * HTTP Cache-Control은 여전히 안 쓴다 — `.claude/plans/remove-http-cache.md`가 이
 * 저장소의 브라우저 캐시를 의도적으로 전부 걷어냈고, 여기서 필요한 건 상위 쿼터 보호다.
 *
 * **revalidate는 신선도 조절기가 아니라 저장 수명 상한이다.** 발표 시각(base stamp)이
 * 캐시 키에 들어 있어서 새 발표가 나오면 키 자체가 바뀐다. 진짜 TTL이 필요한 건
 * 초단기실황 하나뿐이다 — base가 HH00인데 같은 시각 안에서도 10분마다 갱신되기 때문이다.
 * ------------------------------------------------------------------ */

const REVALIDATE_SECONDS: Record<KmaOperation, number> = {
  getUltraSrtNcst: 600, // 같은 정시 안에서도 10분마다 최신 관측으로 바뀐다
  getUltraSrtFcst: 3600, // HH30 발표. 내용은 불변이라 키가 먼저 바뀐다
  getVilageFcst: 21600, // 3시간 간격 8회 발표. 내용 불변
};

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

async function callKma(
  operation: KmaOperation,
  { nx, ny }: { nx: number; ny: number },
  { baseDate, baseTime }: KmaBase,
): Promise<KmaItem[]> {
  if (!KMA_API_KEY) {
    throw new KmaError("NO_KEY", "DATA_GO_KR_WEATHER_KEY가 설정되지 않았습니다.");
  }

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

  return extractItems(envelope.response);
}

/**
 * 오퍼레이션마다 래퍼가 따로 필요하다 — `revalidate`가 래퍼를 만들 때 고정되기 때문이다.
 * 캐시 키는 keyParts + **인자 전체**(operation, nx, ny, baseDate, baseTime)로 만들어진다.
 * 같은 함수를 세 번 감싸므로 keyParts에 오퍼레이션명을 넣어 갈라 준다.
 */
const CACHED: Record<
  KmaOperation,
  (
    operation: KmaOperation,
    grid: { nx: number; ny: number },
    base: KmaBase,
  ) => Promise<KmaItem[]>
> = {
  getUltraSrtNcst: unstable_cache(callKma, ["kma", "getUltraSrtNcst"], {
    revalidate: REVALIDATE_SECONDS.getUltraSrtNcst,
  }),
  getUltraSrtFcst: unstable_cache(callKma, ["kma", "getUltraSrtFcst"], {
    revalidate: REVALIDATE_SECONDS.getUltraSrtFcst,
  }),
  getVilageFcst: unstable_cache(callKma, ["kma", "getVilageFcst"], {
    revalidate: REVALIDATE_SECONDS.getVilageFcst,
  }),
};

/**
 * 실패하면 `KmaError`를 던진다 — 삼키지 않는 게 중요하다. 던져야 캐시가 안 되고,
 * 호출부(`app/api/weather/route.ts`)는 이미 `Promise.allSettled`로 받고 있다.
 */
export function fetchKma(
  operation: KmaOperation,
  grid: { nx: number; ny: number },
  base: KmaBase,
): Promise<KmaItem[]> {
  return CACHED[operation](operation, grid, base);
}
