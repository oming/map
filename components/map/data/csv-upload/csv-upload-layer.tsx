"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { decodeCsvText, parseCsv } from "@/lib/map/csv-parse";
import { buildPointFeatureCollection } from "@/lib/map/csv-to-geojson";
import type { StackLayer } from "@/lib/map/layer-stack";
import { ColumnMappingDialog } from "./column-mapping-dialog";

interface ParsedCsvState {
  fileName: string;
  headers: string[];
  rows: string[][];
}

/**
 * 좌표가 있는 CSV를 업로드해 지도에 포인트로 뿌려보는 테스트 기능. 이 컴포넌트는
 * 업로드 버튼 + 파싱 + 컬럼 매핑 다이얼로그만 담당한다 — 실제 지도 반영은
 * hooks/use-layer-stack.ts가(기존 데이터 레이어·Shapefile 업로드와 함께) 부모
 * 컴포넌트(components/map/data/index.tsx)에서 통합 처리한다. 확인을 누르면 결과를
 * onUpload로 올려보낼 뿐, 지도/레이어 상태를 직접 갖지 않는다.
 */
export function CsvUploadLayer({
  onUpload,
}: {
  onUpload: (layer: StackLayer) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedCsvState | null>(null);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const buffer = await file.arrayBuffer();
    const text = decodeCsvText(buffer);
    const { headers, rows } = parseCsv(text);
    if (headers.length === 0 || rows.length === 0) return;

    setParsed({ fileName: file.name, headers, rows });
  };

  const handleConfirm = (
    latColIndex: number,
    lngColIndex: number,
    color: string,
  ) => {
    if (!parsed) return;
    const { featureCollection, skippedCount } = buildPointFeatureCollection(
      parsed.headers,
      parsed.rows,
      latColIndex,
      lngColIndex,
    );
    onUpload({
      kind: "csv",
      id: crypto.randomUUID(),
      label: `${parsed.fileName} · ${featureCollection.features.length}개${
        skippedCount > 0 ? ` (${skippedCount}개 제외)` : ""
      }`,
      color,
      data: featureCollection,
    });
    setParsed(null);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".csv"
        className="hidden"
        onChange={handleFileChange}
      />
      <Button
        variant="outline"
        size="sm"
        className="rounded-lg border-border bg-popover/95 shadow-lg supports-backdrop-filter:backdrop-blur-xs"
        onClick={() => inputRef.current?.click()}
      >
        <Upload />
        CSV 업로드
      </Button>

      {parsed && (
        <ColumnMappingDialog
          fileName={parsed.fileName}
          headers={parsed.headers}
          rows={parsed.rows}
          onCancel={() => setParsed(null)}
          onConfirm={handleConfirm}
        />
      )}
    </>
  );
}
