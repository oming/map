import type { LayerSpecification } from "maplibre-gl";
import trafficLayersRaw from "@/data/traffic-layers.json";

/**
 * ⚠️ 현재 어떤 스타일 라우트도 이 모듈을 쓰지 않는다 — 실제 도로 스타일은 실측 기반으로
 * 다시 쓴 lib/vworld/traffic-style.ts(v2)다. 이 파일은 채집기(tools/traffic-style-builder)
 * 산출물을 그대로 소비할 수 있는 상태로 남겨 두려고 유지한다(v2와 대조·원복용).
 *
 * data/traffic-layers.json은 V-World 도로(traffic) 스타일을 tools/traffic-style-builder가
 * 자동 채집·변환한 빌드 산출물이라 MapLibre의 LayerSpecification 판별 유니온으로
 * 추론되지 않는다(JSON import는 type/layout 같은 판별 필드까지 전부 넓은 string으로
 * 읽힌다). 단언은 이 파일 한 곳에서만 하고 소비하는 쪽은 타입이 붙은 값을 쓴다 —
 * lib/vworld/poi-layers.ts와 같은 패턴.
 */
export const TRAFFIC_LAYERS = trafficLayersRaw as unknown as LayerSpecification[];

export const TRAFFIC_LAYER_IDS = TRAFFIC_LAYERS.map((layer) => layer.id);
