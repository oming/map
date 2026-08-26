// data.go.kr OpenAPI 공통 페이지네이션 호출 헬퍼 — festival/trash 등 로컬 파일이 아닌
// API를 직접 페이징 호출하는 독립 스크립트(recipes/ 밖)가 공유한다.

// 공공데이터포털 공통 에러코드 표(각 데이터셋 문서 "에러 코드" 절 기준 — 데이터셋마다
// 동일한 표를 쓴다).
export const DATA_GO_KR_ERROR_MESSAGES: Record<string, string> = {
  "00": "NORMAL_CODE (정상)",
  "01": "APPLICATION_ERROR (어플리케이션 에러)",
  "02": "DB_ERROR (데이터베이스 에러)",
  "03": "NODATA_ERROR (데이터없음 에러)",
  "04": "HTTP_ERROR",
  "05": "SERVICETIMEOUT_ERROR (서비스 연결실패 에러)",
  "10": "INVALID_REQUEST_PARAMETER_ERROR (잘못된 요청 파라메터 에러)",
  "11": "NO_MANDATORY_REQUEST_PARAMETERS_ERROR (필수요청 파라메터가 없음)",
  "12": "NO_OPENAPI_SERVICE_ERROR (해당 오픈API서비스가 없거나 폐기됨)",
  "20": "SERVICE_ACCESS_DENIED_ERROR (서비스 접근거부)",
  "21": "TEMPORARILY_DISABLE_THE_SERVICEKEY_ERROR (일시적으로 사용할 수 없는 서비스 키)",
  "22": "LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR (서비스 요청제한횟수 초과에러)",
  "30": "SERVICE_KEY_IS_NOT_REGISTERED_ERROR (등록되지 않은 서비스키)",
  "31": "DEADLINE_HAS_EXPIRED_ERROR (기한만료된 서비스키)",
  "32": "UNREGISTERED_IP_ERROR (등록되지 않은 IP)",
  "33": "UNSIGNED_CALL_ERROR (서명되지 않은 호출)",
  "99": "UNKNOWN_ERROR (기타에러)",
};

export interface DataGoKrResponse<Item> {
  header: { resultCode: string; resultMsg: string };
  body?: {
    items?: Item[] | { item: Item[] } | "";
    totalCount?: number;
  };
}

const MAX_RETRIES = 5;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** items가 배열/{item:[...]}/빈 문자열 중 어느 모양으로 와도 배열로 통일한다. */
export function extractDataGoKrItems<Item>(
  body: DataGoKrResponse<Item>["body"],
): Item[] {
  if (!body || !body.items) return [];
  if (Array.isArray(body.items)) return body.items;
  if (Array.isArray(body.items.item)) return body.items.item;
  return [];
}

/**
 * pageNo/numOfRows 페이지 하나를 재시도(exponential backoff, 최대 5회)와 함께 호출한다.
 * HTTP 레벨 실패만 재시도 대상이다 — API 자체 에러코드(resultCode !== "00")는 호출부가
 * `DATA_GO_KR_ERROR_MESSAGES`로 해석해서 처리한다.
 */
export async function fetchDataGoKrPage<Item>(
  apiUrl: string,
  apiKey: string,
  pageNo: number,
  numOfRows: number,
  extraParams?: Record<string, string>,
): Promise<DataGoKrResponse<Item>> {
  const url = new URL(apiUrl);
  url.searchParams.set("serviceKey", apiKey);
  url.searchParams.set("pageNo", String(pageNo));
  url.searchParams.set("numOfRows", String(numOfRows));
  url.searchParams.set("type", "json");
  for (const [key, value] of Object.entries(extraParams ?? {})) {
    url.searchParams.set(key, value);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as DataGoKrResponse<Item>;
    } catch (err) {
      lastError = err;
      if (attempt < MAX_RETRIES - 1) await sleep(500 * 2 ** attempt);
    }
  }
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`페이지 ${pageNo} 요청 실패 (재시도 소진): ${message}`);
}
