import { NextRequest, NextResponse } from "next/server";

import { fetchAirQuality, type AirQuality } from "@/lib/airkorea/client";

/**
 * 지도 중심 좌표의 대기질.
 *
 * `/api/weather`에서 **일부러 떼어낸 라우트**다. 에어코리아가 간헐적으로 10초를 끌다
 * HTTP 504를 내는데(정상 0.12초), 이게 날씨 응답에 묶여 있으면 칩이 뜨는 데 11초가
 * 걸렸다(실측). 대기질은 상세 팝업에만 나오는 정보라 팝업을 열 때 따로 부른다
 * (`hooks/use-air-quality.ts`).
 */
export interface AirQualityResponse {
  /** 최근접 측정소가 30km 밖이거나 조회 실패면 null. */
  air: AirQuality | null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const lat = Number(searchParams.get("lat"));
  const lng = Number(searchParams.get("lng"));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", text: "lat/lng이 필요합니다." } },
      { status: 400 },
    );
  }

  // fetchAirQuality는 어떤 실패에서도 throw하지 않고 null을 돌려준다.
  const air = await fetchAirQuality(lng, lat);

  return NextResponse.json({ air } satisfies AirQualityResponse);
}
