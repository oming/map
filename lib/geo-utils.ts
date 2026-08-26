import type { Map as MaplibreMap } from "maplibre-gl";

const SEARCH_BBOX_PADDING_PX = 40;

// 뷰포트를 화면 픽셀 기준으로 사방 paddingPx만큼 안쪽으로 줄인 사각형의 bbox를 반환한다.
// 검색 결과가 항상 화면 안에만 나오도록(지도를 움직이지 않는 설계라 뷰포트 밖으로 넓히면
// 마커가 화면 밖에 찍힘) bbox를 뷰포트 밖으로 확장하지 않고, 가장자리에 걸친 마커가
// 잘려 보이지 않을 정도의 여유만 안쪽으로 둔다.
//
// 두 변의 델타가 아니라 안쪽 사각형의 네 꼭짓점을 각각 unproject하는 이유: 이 지도는
// dragRotate/pitchWithRotate를 막아두지 않아 화면이 회전될 수 있고, 회전 상태에서는
// 화면 좌표계의 사각형이 지리 좌표계에서 사각형이 아니다 — 네 꼭짓점을 개별 변환해야
// 회전 여부와 무관하게 안쪽 사각형을 온전히 포함하는 bbox가 나온다.
export function paddedViewportBBox(
  map: MaplibreMap,
  paddingPx: number = SEARCH_BBOX_PADDING_PX,
): string {
  const canvas = map.getCanvas();
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;

  const left = Math.min(paddingPx, width / 2);
  const top = Math.min(paddingPx, height / 2);
  const right = width - left;
  const bottom = height - top;

  const corners = [
    map.unproject([left, top]),
    map.unproject([right, top]),
    map.unproject([right, bottom]),
    map.unproject([left, bottom]),
  ];

  const lngs = corners.map((c) => c.lng);
  const lats = corners.map((c) => c.lat);

  return `${Math.min(...lngs)},${Math.min(...lats)},${Math.max(...lngs)},${Math.max(...lats)}`;
}
