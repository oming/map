"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PbfReader } from "pbf";
import { VectorTile } from "@mapbox/vector-tile";
import { fromVectorTileJs } from "@maplibre/vt-pbf";
import {
  FullscreenControl,
  GeolocateControl,
  Map,
  NavigationControl,
  ScaleControl,
  addProtocol,
  setWorkerUrl,
  ErrorEvent,
} from "maplibre-gl";

import { isVWorldPoiTileUrl } from "@/lib/vworld/config";
import { BASEMAPS, resolveBasemapId } from "@/lib/map/basemaps";
import { migrateLegacyHash, readHashParam } from "@/lib/map/hash-state";
import { attachClickRouter } from "@/lib/map/click-router";

import { Search } from "./search";
import { BasemapSwitcher } from "./basemap/switcher";
import { WeatherControl } from "./weather";
import { ReactControl } from "./react-control";
import { MapContext } from "./map-context";

setWorkerUrl("/maplibre-gl-worker.mjs");

// 독도·제주(마라도)까지 대한민국 영토 전체가 보이는 기본 진입 뷰(신규 방문 시). 좌표 해시가
// 있는 URL은 이 값 대신 해시를 사용한다.
// 중심 위도는 36.5(한반도 중앙)가 아니라 36.0으로 남쪽에 살짝 치우치게 뒀다 — 36.5는
// 마라도(33.11N)까지 여유가 0.69°뿐이라 남쪽이 빡빡했다.
const INITIAL_VIEW_CENTER: [number, number] = [127.8, 36.0];
const INITIAL_VIEW_ZOOM = 6;

const REVERSE_PROTOCOL = "reverse";

/**
 * V-World POI 벡터타일 응답을 가로채 레이어 이름을 전부 "poi"로 바꿔 다시 인코딩한다.
 * V-World는 타일마다 레이어 이름이 제각각인데 스타일(data/poi-layers.json)은 단일
 * source-layer를 기대하기 때문이다. POI 타일에만 적용된다(isVWorldPoiTileUrl) —
 * traffic 타일은 레이어명(vl_ex_hwrdcenl_l_0612 …) 자체가 스타일 키라 이 프로토콜을
 * 타면 안 된다.
 */
function registerReverseProtocol(): void {
  addProtocol(REVERSE_PROTOCOL, async (params) => {
    const url = params.url.replace(REVERSE_PROTOCOL + "://", "");

    return fetch(url)
      .then((response) => response.arrayBuffer())
      .then((buffer) => new VectorTile(new PbfReader(buffer)))
      .then((tile) => {
        const renamedTile: VectorTile = {
          layers: Object.entries(tile.layers).reduce(
            (renamed, [layerId, layer]) => ({
              ...renamed,
              [layerId]: {
                ...layer,
                name: "poi",
                // 이 래퍼는 no-op처럼 보이지만 지우면 안 된다 — 위 스프레드는 own
                // enumerable 속성만 복사하므로 프로토타입 메서드인 feature()가
                // 사라지고, fromVectorTileJs가 피처를 못 읽어 타일이 빈 채로 나온다.
                feature: (index: number) => layer.feature(index),
              },
            }),
            {},
          ),
        };
        return renamedTile;
      })
      .then((tile) => {
        // fromVectorTileJs는 pbf의 finish() 결과인 "길이가 맞춰진" Uint8Array를 준다.
        // 여기에 .buffer를 그대로 쓰면 pbf가 2의 거듭제곱으로 키워 둔 **용량 전체**가
        // 넘어가 실데이터 뒤에 쓰레기 바이트가 붙는다(실측: POI z14 타일 1,286B →
        // .buffer 2,048B, 꼬리 762B). 뷰를 잘라 정확한 크기의 ArrayBuffer를 넘긴다.
        const encoded = fromVectorTileJs(tile);
        return encoded.buffer.slice(
          encoded.byteOffset,
          encoded.byteOffset + encoded.byteLength,
        );
      })
      .then((data) => ({ data }));
  });
}

export default function VWorldMap({
  children,
}: {
  children?: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mapInstance, setMapInstance] = useState<Map | null>(null);
  const [styleReady, setStyleReady] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapInstance) return;

    // new Map() 이전에 실행 — 구버전 '#zoom/lat/lng' 링크를 '#map=zoom/lat/lng'로 옮긴다.
    migrateLegacyHash();

    // addProtocol은 MapLibre 전역 레지스트리라 map 인스턴스에 묶이지 않는다. 언마운트 시
    // removeProtocol을 부르지 않는 이유는, 같은 프로토콜을 재등록해도 덮어쓰기라 무해하고
    // 해제 타이밍을 잘못 잡으면 아직 살아 있는 타일 요청이 깨지기 때문이다.
    registerReverseProtocol();

    const initialBasemapId = resolveBasemapId(readHashParam("base"));

    const map = new Map({
      container: containerRef.current,
      style: BASEMAPS[initialBasemapId].styleUrl,
      hash: "map",
      center: INITIAL_VIEW_CENTER,
      zoom: INITIAL_VIEW_ZOOM,
      minZoom: 4.5, // 4.5보다 낮으면 V-World 벡터타일이 깨진다(실측 확인)
      // V-World 벡터 정렬 배경(getVWorldVectorBackgroundUrl, /req/wmts/vector/{KEY}/Base/{z}/{x}/{y}.png)
      // 실측 커버리지 기준 — z7~z9 타일 그리드를 직접 호출해 빈 타일(~190/438바이트)과
      // 실데이터 응답(1KB+)을 구분해 경계를 잡고, 화면에서 육안으로 미세 조정했다.
      // WMTSCapabilities.xml의 WGS84BoundingBox(1.0.0 래스터 API 값)는 이 프로젝트가 쓰는
      // 벡터 엔드포인트와 달라 범위가 어긋난다. vworldPoi 소스도 같은 커버리지를 공유해
      // 베이스맵 3종(브이월드/위성/OSM) 공통으로 쓴다.
      maxBounds: [
        [115.1, 29.6],
        [142.4, 45.8],
      ],
    });

    map.setTransformRequest((url, resourceType) => {
      if (isVWorldPoiTileUrl(url) && resourceType === "Tile") {
        return { url: REVERSE_PROTOCOL + "://" + url };
      }
      return undefined;
    });

    // top-right 컨트롤은 등록 순서대로 위에서 아래로 쌓인다. 날씨 칩은 가로로 넓어
    // 아이콘 버튼들 사이에 끼면 스택이 어긋나므로 맨 위에 둔다.
    map.addControl(new ReactControl(WeatherControl, {}), "top-right");
    map.addControl(
      new ReactControl(BasemapSwitcher, { initialId: initialBasemapId }),
      "top-right",
    );
    map.addControl(new NavigationControl(), "top-right");
    map.addControl(
      new GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
      }),
    );
    map.addControl(new FullscreenControl());
    map.addControl(
      new ScaleControl({
        maxWidth: 80,
        unit: "metric",
      }),
    );

    map.addControl(new ReactControl(Search, {}), "top-left");

    const detachClickRouter = attachClickRouter(map);

    // setStyle(베이스맵 전환) 시작 시점. 'styledataloading'은 Style.loadURL/loadJSON
    // 진입에서만 발화하고 addLayer/addSource로는 발화하지 않는다. 여기서 false로 내려야
    // useLayerStack이 옛 스타일이 살아 있는 동안 dl-* 레이어를 정리하고, 이어지는
    // 'style.load'에서 새 스타일에 다시 붙인다(lib/map/layer-lifecycle.ts의 try/catch가
    // 전환 도중 예외를 방어하지만, 이 순서 덕분에 teardown이 항상 유효한 스타일 위에서 일어난다).
    map.on("styledataloading", () => setStyleReady(false));
    map.on("style.load", () => setStyleReady(true));
    map.on("remove", () => setStyleReady(false));

    map.on("error", (e: ErrorEvent) =>
      console.error("[MapLibre error]", e.error),
    );

    map.setMissingStyleImageResolver((id) => {
      console.warn("[스프라이트에 없는 cl_id]", id);
    });

    setMapInstance(map);
    return () => {
      detachClickRouter();
      map.remove();
      setMapInstance(null);
    };
  }, []);

  return (
    <MapContext.Provider value={{ map: mapInstance, styleReady }}>
      <div ref={containerRef} className="w-full h-full" />
      {mapInstance &&
        createPortal(
          <div className="pointer-events-none absolute inset-0 z-[3]">
            {children}
          </div>,
          mapInstance.getContainer(),
        )}
    </MapContext.Provider>
  );
}
