"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { ColorField } from "@/components/map/data/color-field";
import { randomLayerColor } from "@/lib/map/random-color";

const PREVIEW_ROW_LIMIT = 5;

export function ColumnMappingDialog({
  fileName,
  headers,
  rows,
  onCancel,
  onConfirm,
}: {
  fileName: string;
  headers: string[];
  rows: string[][];
  onCancel: () => void;
  onConfirm: (
    latColIndex: number,
    lngColIndex: number,
    color: string,
  ) => void;
}) {
  const [latIndex, setLatIndex] = useState<number | null>(null);
  const [lngIndex, setLngIndex] = useState<number | null>(null);
  const [color, setColor] = useState(() => randomLayerColor());

  const columnItems = headers.map((header, index) => ({
    value: index,
    label: `${index + 1}. ${header || `컬럼${index + 1}`}`,
  }));
  const canConfirm =
    latIndex != null && lngIndex != null && latIndex !== lngIndex;

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>좌표 컬럼 선택</DialogTitle>
          <DialogDescription>
            {fileName} · {rows.length}개 행, {headers.length}개 컬럼. 위도/경도
            컬럼을 지정하면 지도에 포인트로 표시합니다.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-3">
          <div className="flex flex-1 flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">위도(lat) 컬럼</span>
            <Select
              items={columnItems}
              value={latIndex}
              onValueChange={(value) => setLatIndex(value)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="컬럼 선택" />
              </SelectTrigger>
              <SelectContent>
                {columnItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-1 flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">경도(lng) 컬럼</span>
            <Select
              items={columnItems}
              value={lngIndex}
              onValueChange={(value) => setLngIndex(value)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="컬럼 선택" />
              </SelectTrigger>
              <SelectContent>
                {columnItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="max-h-48 overflow-auto rounded-lg border border-border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted">
              <tr>
                {headers.map((header, index) => (
                  <th
                    key={index}
                    className="whitespace-nowrap px-2 py-1 text-left font-medium text-muted-foreground"
                  >
                    {index + 1}. {header || `컬럼${index + 1}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, PREVIEW_ROW_LIMIT).map((row, rowIndex) => (
                <tr key={rowIndex} className="border-t border-border">
                  {headers.map((_, colIndex) => (
                    <td
                      key={colIndex}
                      className="max-w-32 truncate px-2 py-1 text-foreground"
                    >
                      {row[colIndex] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ColorField color={color} onChange={setColor} />

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            취소
          </Button>
          <Button
            disabled={!canConfirm}
            onClick={() => {
              if (latIndex != null && lngIndex != null) {
                onConfirm(latIndex, lngIndex, color);
              }
            }}
          >
            지도에 표시
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
