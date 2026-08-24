import type { DataLayerIds } from "@/lib/map/data-layer-setup";
import type { DataLayerDef } from "@/lib/map/datasets/types";
import type { FillLayerIds, LineLayerIds } from "@/lib/map/vector-layer-setup";
import type { CsvPointCollection } from "@/lib/map/csv-to-geojson";
import type { ShapefileGeometryKind } from "@/lib/map/shapefile-parse";

/**
 * 기존 공공데이터 레이어(DATA_LAYERS)와 CSV/Shapefile 업로드가 함께 들어가는 단일
 * 스택의 원소 타입. 배열 순서가 곧 지도 z-order다(hooks/use-layer-stack.ts가 이
 * 배열을 순서대로 addLayer한다) — 스택 패널(components/map/data/layer-stack-panel.tsx)의
 * 드래그 순서 변경이 이 배열을 재배치하는 것만으로 지도 렌더링 순서에 그대로 반영된다.
 */
export type StackLayer =
  | {
      kind: "curated";
      id: string;
      def: DataLayerDef;
    }
  | {
      kind: "csv";
      id: string;
      /** 스택 패널에 그대로 표시되는 이름 — 업로드 시점에 파일명+지점 수를 미리 조합해둔다. */
      label: string;
      color: string;
      data: CsvPointCollection;
    }
  | {
      kind: "shapefile";
      id: string;
      label: string;
      color: string;
      geometryKind: ShapefileGeometryKind;
      data: GeoJSON.FeatureCollection;
    };

export function csvLayerIds(id: string): DataLayerIds {
  return {
    source: `csv-upload-${id}`,
    point: `csv-upload-${id}-point`,
    cluster: `csv-upload-${id}-cluster`,
    clusterCount: `csv-upload-${id}-cluster-count`,
    image: `csv-upload-${id}-pin`,
  };
}

export function shapefilePointIds(id: string): DataLayerIds {
  return {
    source: `shapefile-upload-${id}`,
    point: `shapefile-upload-${id}-point`,
    cluster: `shapefile-upload-${id}-cluster`,
    clusterCount: `shapefile-upload-${id}-cluster-count`,
    image: `shapefile-upload-${id}-pin`,
  };
}

export function shapefileLineIds(id: string): LineLayerIds {
  return {
    source: `shapefile-upload-${id}`,
    line: `shapefile-upload-${id}-line`,
  };
}

export function shapefileFillIds(id: string): FillLayerIds {
  return {
    source: `shapefile-upload-${id}`,
    fill: `shapefile-upload-${id}-fill`,
    outline: `shapefile-upload-${id}-outline`,
  };
}
