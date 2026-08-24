"use client";

import { useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Popup, type Map as MaplibreMap } from "maplibre-gl";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface UploadSelectedFeature {
  properties: Record<string, string>;
  coordinates: [number, number];
}

function PopupContent({
  selected,
  onClose,
}: {
  selected: UploadSelectedFeature;
  onClose: () => void;
}) {
  const fields = Object.entries(selected.properties);

  return (
    <div className="flex max-h-64 w-64 flex-col gap-1.5 text-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="font-heading font-medium text-foreground">업로드 항목</p>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onClose}
          aria-label="닫기"
          className="-mt-0.5 -mr-0.5"
        >
          <XIcon />
        </Button>
      </div>
      <dl className="flex flex-col gap-0.5 overflow-y-auto text-xs">
        {fields.map(([key, value]) => (
          <div key={key} className="flex gap-1.5">
            <dt className="shrink-0 text-muted-foreground">{key}</dt>
            <dd className="text-foreground">{value || "-"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * 업로드 레이어(CSV/Shapefile) 클릭 시 뜨는 팝업. 필드 개수 제한/상세보기 없이
 * 속성 전체를 나열한다 — 두 업로드 기능이 공유하는 컴포넌트.
 */
export function UploadPopup({
  map,
  selected,
  onClose,
}: {
  map: MaplibreMap | null;
  selected: UploadSelectedFeature | null;
  onClose: () => void;
}) {
  const popupRef = useRef<Popup | null>(null);
  const rootRef = useRef<Root | null>(null);

  useEffect(() => {
    return () => {
      const popup = popupRef.current;
      const root = rootRef.current;
      popupRef.current = null;
      rootRef.current = null;
      popup?.remove();
      setTimeout(() => root?.unmount(), 0);
    };
  }, []);

  useEffect(() => {
    if (!map || !selected) {
      const popup = popupRef.current;
      popupRef.current = null;
      popup?.remove();
      return;
    }

    if (!popupRef.current) {
      const container = document.createElement("div");
      rootRef.current = createRoot(container);
      popupRef.current = new Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 12,
        maxWidth: "none",
      }).setDOMContent(container);
    }

    popupRef.current.setLngLat(selected.coordinates).addTo(map);
    rootRef.current?.render(
      <PopupContent selected={selected} onClose={onClose} />,
    );
  }, [map, selected, onClose]);

  return null;
}
