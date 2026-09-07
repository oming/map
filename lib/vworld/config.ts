import { SITE_URL } from "@/lib/site";

const VWORLD_API_BASE = "https://api.vworld.kr";

export const VWORLD_API_KEY = process.env.NEXT_PUBLIC_VWORLD_API_KEY ?? "";

/** V-World 서비스 등록 도메인 — SITE_URL의 호스트명으로 자동 유도(별도 env 불필요) */
export const VWORLD_DOMAIN = SITE_URL ? new URL(SITE_URL).hostname : "";

export const VWORLD_VECTOR_LAYERS = {
  poi: "poi",
  traffic: "traffic",
} as const;
export type VWorldVectorLayer = keyof typeof VWORLD_VECTOR_LAYERS;

export const VWORLD_VECTOR_MIN_ZOOM = 6;
export const VWORLD_VECTOR_MAX_ZOOM = 19;

/**
 * traffic 타일은 z9부터만 존재한다 — POI와 다르다.
 *
 * getTile 엔드포인트가 받아주는 tileMatrix 범위는 6~19(z5는 "tilematrix 파라미터의
 * 값이 유효한 범위를 넘었습니다")지만, 그건 엔드포인트 공통 스펙이고 레이어별 보장이
 * 아니다. 한국 전역(124.5~131.0E, 33.0~38.7N)을 타일 단위로 훑어 실측한 결과:
 *
 *   traffic  z6 0/4장,  z7 0/9장,  z8 0/36장,  z9 52/110장
 *   poi      z6 4/4장,  z7 8/9장,  z8 22/36장, z9 54/110장
 *
 * z8 이하 traffic은 한 장도 없이 전부 FileNotFound("서비스 제공영역이 아닙니다")다.
 * 같은 좌표로 POI가 정상 응답하므로 좌표계 문제가 아니라 V-World가 traffic 타일을
 * z9부터만 만드는 것이다. minzoom을 6으로 두면 z6~8에서 매번 실패할 요청을 보내고,
 * 200 + XML 에러 본문이 돌아와 PBF 파서가 헛돌게 된다.
 */
export const VWORLD_TRAFFIC_MIN_ZOOM = 9;

const VWORLD_TILE_PATH = `${VWORLD_API_BASE}/req/wmts/vector/getTile/`;

/** 벡터타일(.pbf) — {z}/{x}/{y} 순서, 직접 호출 (CORS 문제 없음 확인됨) */
export function getVWorldVectorTileUrl(layer: VWorldVectorLayer): string {
  return `${VWORLD_TILE_PATH}${VWORLD_API_KEY}/${VWORLD_VECTOR_LAYERS[layer]}/{z}/{x}/{y}.pbf`;
}

/** 벡터타일과 격자가 맞는 전용 배경지도(.png) — 직접 호출 */
export function getVWorldVectorBackgroundUrl(layer: "Base" = "Base"): string {
  return `${VWORLD_API_BASE}/req/wmts/vector/${VWORLD_API_KEY}/${layer}/{z}/{x}/{y}.png`;
}

export const VWORLD_RASTER_MIN_ZOOM = 6;
export const VWORLD_RASTER_MAX_ZOOM = 19; // z20부터는 V-World가 XML 에러를 준다(실측 확인)

/**
 * 일반 래스터 WMTS — 벡터 정렬 배경(getVWorldVectorBackgroundUrl)과는 **다른 엔드포인트**다.
 * 경로 순서가 {z}/{y}/{x}(행/열)이고, Satellite는 .jpeg / Hybrid는 .png만 응답한다(실측 확인).
 */
export function getVWorldRasterTileUrl(layer: "Satellite" | "Hybrid"): string {
  const ext = layer === "Satellite" ? "jpeg" : "png";
  return `${VWORLD_API_BASE}/req/wmts/1.0.0/${VWORLD_API_KEY}/${layer}/{z}/{y}/{x}.${ext}`;
}

const VWORLD_POI_TILE_PREFIX = `${VWORLD_TILE_PATH}${VWORLD_API_KEY}/${VWORLD_VECTOR_LAYERS.poi}/`;

/**
 * setTransformRequest에서 getTile 요청을 reverse:// 프로토콜로 우회시킬 때 쓰는 URL 판별.
 * POI 타일만 대상이다 — POI는 타일마다 레이어명이 제각각(mv_vctl_poi_15 등)이라 단일
 * source-layer로 정규화해야 하지만, traffic 타일은 레이어명(vl_ex_hwrdcenl_l_0612 …)
 * 자체가 스타일이 참조하는 키라 절대 이름을 바꾸면 안 된다.
 */
export function isVWorldPoiTileUrl(url: string): boolean {
  return url.startsWith(VWORLD_POI_TILE_PREFIX);
}

/** V-World 주소/장소 검색(search) API 엔드포인트 */
export function getVWorldSearchUrl(): string {
  return `${VWORLD_API_BASE}/req/search`;
}

/** V-World 역지오코딩(getAddress) API 엔드포인트 — 좌표 → 행정구역명 */
export function getVWorldReverseGeocodeUrl(): string {
  return `${VWORLD_API_BASE}/req/address`;
}
