"use client";

import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMap, useStyleReady } from "@/components/map/map-context";
import { DATA_LAYERS, getDataLayer } from "@/lib/map/datasets";
import { useLayerStack } from "@/hooks/use-layer-stack";
import {
  readHashParam,
  writeHashParam,
  subscribeHashChange,
} from "@/lib/map/hash-state";
import { DataLayerPicker } from "./data-layer-picker";
import { DetailSheet } from "./detail-sheet";
import { DetailPopup } from "./detail-popup";
import { CsvUploadLayer } from "./csv-upload/csv-upload-layer";
import { ShapefileUploadLayer } from "./shapefile-upload/shapefile-upload-layer";
import { LayerStackPanel } from "./layer-stack-panel";
import { UploadPopup } from "./upload-popup";
import type { StackLayer } from "@/lib/map/layer-stack";

function readActiveCuratedIds(): string[] {
  const raw = readHashParam("layers");
  if (!raw) return [];
  const knownIds = new Set(DATA_LAYERS.map((layer) => layer.id));
  return raw.split(",").filter((id) => knownIds.has(id));
}

function curatedStackItem(id: string): StackLayer | null {
  const def = getDataLayer(id);
  return def ? { kind: "curated", id: def.id, def } : null;
}

/** VWorldMap의 children으로 마운트한다 — 지도 컨테이너에 포털되어 useMap()이 동작한다. */
export function DataLayers() {
  const map = useMap({ optional: true });
  const styleReady = useStyleReady();

  // 기존 데이터 레이어(공중화장실 등)와 CSV/Shapefile 업로드를 하나의 순서 배열로
  // 관리한다 — 배열 순서가 곧 지도 z-order라 두 종류를 따로 관리하면 서로의 상대적
  // 순서를 제어할 수 없다(hooks/use-layer-stack.ts 참고). 업로드 레이어는 휘발성이라
  // URL 해시에는 kind:"curated" 항목의 id만 순서대로 저장한다.
  const [stack, setStack] = useState<StackLayer[]>(() =>
    readActiveCuratedIds()
      .map(curatedStackItem)
      .filter((item) => item != null),
  );

  useEffect(
    () =>
      subscribeHashChange(() => {
        // 뒤로/앞으로가기, 북마크 진입으로 해시가 바뀌는 경우만 구독한다. 업로드
        // 레이어는 해시에 없으므로 그대로 유지하고, 기존 레이어 부분만 새로 읽어
        // 맨 뒤(최상단)에 다시 쌓는다.
        setStack((prev) => [
          ...prev.filter((item) => item.kind !== "curated"),
          ...readActiveCuratedIds()
            .map(curatedStackItem)
            .filter((item) => item != null),
        ]);
      }),
    [],
  );

  const writeCuratedHash = (next: StackLayer[]) => {
    const ids = next
      .filter((item) => item.kind === "curated")
      .map((item) => item.id);
    writeHashParam("layers", ids.join(","));
  };

  const toggleCuratedLayer = (id: string) => {
    setStack((prev) => {
      const isActive = prev.some(
        (item) => item.kind === "curated" && item.id === id,
      );
      const next = isActive
        ? prev.filter((item) => !(item.kind === "curated" && item.id === id))
        : [...prev, curatedStackItem(id)].filter(
            (item): item is StackLayer => item != null,
          );
      writeCuratedHash(next);
      return next;
    });
  };

  const addUploadedLayer = (layer: StackLayer) =>
    setStack((prev) => [...prev, layer]);

  const removeStackLayer = (id: string) => {
    setStack((prev) => {
      const next = prev.filter((item) => item.id !== id);
      writeCuratedHash(next);
      return next;
    });
  };

  const reorderStack = (fromIndex: number, toIndex: number) =>
    setStack((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      writeCuratedHash(next);
      return next;
    });

  const clearStack = () => {
    setStack([]);
    writeHashParam("layers", null);
  };

  const {
    curatedSelected,
    clearCuratedSelected,
    uploadSelected,
    clearUploadSelected,
  } = useLayerStack(map, styleReady, stack);

  // 마커 클릭 시 항상 팝업부터 보여준다 — "상세보기"를 눌러야 true가 된다.
  // 새 피처를 선택할 때마다 이전 피처의 Sheet가 열려있던 상태는 신경 쓰지 않고 리셋한다.
  // (effect가 아니라 렌더 중에 조정 — https://react.dev/learn/you-might-not-need-an-effect)
  const [sheetOpen, setSheetOpen] = useState(false);
  const [prevCuratedSelected, setPrevCuratedSelected] =
    useState(curatedSelected);
  if (curatedSelected !== prevCuratedSelected) {
    setPrevCuratedSelected(curatedSelected);
    setSheetOpen(false);
  }

  const activeCuratedIds = stack
    .filter((item) => item.kind === "curated")
    .map((item) => item.id);

  // CSV/Shapefile 업로드 버튼은 접어 둔다 — 기본은 닫힘.
  const [toolsOpen, setToolsOpen] = useState(false);

  return (
    <>
      <div className="pointer-events-auto absolute bottom-[calc(6.5rem+env(safe-area-inset-bottom))] left-3 flex flex-wrap items-start gap-1.5">
        <DataLayerPicker
          layers={DATA_LAYERS}
          activeIds={activeCuratedIds}
          onToggle={toggleCuratedLayer}
        />
        {/* 데이터 레이어만 항상 노출하고 나머지 도구는 접어 둔다 — 좁은 모바일
            화면에서 버튼이 늘어날수록 가로로 넘쳐 지도를 가리기 때문이다. */}
        {toolsOpen && (
          <>
            <CsvUploadLayer onUpload={addUploadedLayer} />
            <ShapefileUploadLayer onUpload={addUploadedLayer} />
          </>
        )}
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={toolsOpen ? "업로드 도구 접기" : "업로드 도구 펼치기"}
          aria-expanded={toolsOpen}
          className="rounded-lg border-border bg-popover/95 shadow-lg supports-backdrop-filter:backdrop-blur-xs"
          onClick={() => setToolsOpen((open) => !open)}
        >
          {toolsOpen ? <X /> : <Plus />}
        </Button>
      </div>
      <LayerStackPanel
        layers={stack.map((item) => ({
          id: item.id,
          label: item.kind === "curated" ? item.def.label : item.label,
          color: item.kind === "curated" ? item.def.color : item.color,
        }))}
        onReorder={reorderStack}
        onRemove={removeStackLayer}
        onClearAll={clearStack}
      />
      <UploadPopup
        map={map}
        selected={uploadSelected}
        onClose={clearUploadSelected}
      />
      <DetailPopup
        map={map}
        selected={sheetOpen ? null : curatedSelected}
        onOpenSheet={() => setSheetOpen(true)}
        onClose={clearCuratedSelected}
      />
      <DetailSheet
        selected={sheetOpen ? curatedSelected : null}
        onOpenChange={(open) => {
          if (!open) clearCuratedSelected();
        }}
        container={map?.getContainer()}
      />
    </>
  );
}
