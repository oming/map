"use client";

import { useState, type DragEvent } from "react";
import { ChevronDown, GripVertical, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface LayerStackItem {
  id: string;
  label: string;
  color: string;
}

/**
 * 기존 데이터 레이어(공중화장실 등)와 CSV/Shapefile 업로드가 함께 들어가는 통합
 * 스택 패널. 업로드 버튼과는 별개 영역이다. 배열의 뒤쪽(나중에 추가된 것)이 지도
 * 최상단이므로, 화면에는 배열을 뒤집어서 보여준다 — 맨 위 항목 = 지도에서 가장
 * 위에 그려지는 레이어.
 *
 * 순수 HTML5 Drag and Drop API로 순서를 바꾼다(새 의존성 없음) — 데스크탑 마우스
 * 기준이라 터치에서는 드래그가 동작하지 않는다.
 */
export function LayerStackPanel({
  layers,
  onReorder,
  onRemove,
  onClearAll,
}: {
  layers: LayerStackItem[];
  onReorder: (fromIndex: number, toIndex: number) => void;
  onRemove: (id: string) => void;
  onClearAll: () => void;
}) {
  const [dragDisplayIndex, setDragDisplayIndex] = useState<number | null>(null);
  const [overDisplayIndex, setOverDisplayIndex] = useState<number | null>(null);
  // 레이어가 늘어나면 패널이 지도를 크게 가리므로 헤더만 남기고 접을 수 있게 한다.
  const [collapsed, setCollapsed] = useState(false);

  if (layers.length === 0) return null;

  const displayOrder = [...layers].reverse();
  const toArrayIndex = (displayIndex: number) =>
    layers.length - 1 - displayIndex;

  const handleDrop = (targetDisplayIndex: number) => {
    if (dragDisplayIndex != null && dragDisplayIndex !== targetDisplayIndex) {
      onReorder(
        toArrayIndex(dragDisplayIndex),
        toArrayIndex(targetDisplayIndex),
      );
    }
    setDragDisplayIndex(null);
    setOverDisplayIndex(null);
  };

  return (
    <div className="pointer-events-auto absolute bottom-[calc(9.5rem+env(safe-area-inset-bottom))] left-3 flex max-h-64 w-56 flex-col gap-1 overflow-y-auto rounded-lg border border-border bg-popover/95 p-1.5 shadow-lg supports-backdrop-filter:backdrop-blur-xs">
      <div className="flex items-center justify-between px-1">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
          className="flex flex-1 items-center gap-1 text-xs font-medium text-muted-foreground"
        >
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform",
              collapsed && "-rotate-90",
            )}
          />
          표시 중인 레이어
          <span className="tabular-nums">{layers.length}</span>
        </button>
        <Button
          variant="ghost"
          size="xs"
          onClick={onClearAll}
          className="h-5 px-1.5 text-xs text-muted-foreground"
        >
          전체 닫기
        </Button>
      </div>
      {!collapsed &&
        displayOrder.map((layer, displayIndex) => (
          <div
            key={layer.id}
            draggable
            onDragStart={(event: DragEvent<HTMLDivElement>) => {
              event.dataTransfer.effectAllowed = "move";
              setDragDisplayIndex(displayIndex);
            }}
            onDragOver={(event: DragEvent<HTMLDivElement>) => {
              event.preventDefault();
              setOverDisplayIndex(displayIndex);
            }}
            onDrop={(event: DragEvent<HTMLDivElement>) => {
              event.preventDefault();
              handleDrop(displayIndex);
            }}
            onDragEnd={() => {
              setDragDisplayIndex(null);
              setOverDisplayIndex(null);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm",
              overDisplayIndex === displayIndex &&
                dragDisplayIndex !== displayIndex &&
                "bg-accent",
              dragDisplayIndex === displayIndex && "opacity-50",
            )}
          >
            <GripVertical className="size-3.5 shrink-0 cursor-grab text-muted-foreground" />
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: layer.color }}
            />
            <span className="flex-1 truncate">{layer.label}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => onRemove(layer.id)}
              aria-label={`${layer.label} 레이어 삭제`}
            >
              <XIcon />
            </Button>
          </div>
        ))}
    </div>
  );
}
