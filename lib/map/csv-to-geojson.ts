export type CsvPointCollection = GeoJSON.FeatureCollection<
  GeoJSON.Point,
  Record<string, string>
>;

export interface CsvFeatureCollectionResult {
  featureCollection: CsvPointCollection;
  skippedCount: number;
}

function parseCoordinate(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === "") return null;
  const value = Number(raw.trim());
  return Number.isFinite(value) ? value : null;
}

/** CSV 행을 Point Feature로 변환한다. properties는 전체 컬럼(위경도 컬럼 포함)을 그대로 담는다. */
export function buildPointFeatureCollection(
  headers: string[],
  rows: string[][],
  latColIndex: number,
  lngColIndex: number,
): CsvFeatureCollectionResult {
  const features: GeoJSON.Feature<GeoJSON.Point, Record<string, string>>[] =
    [];
  let skippedCount = 0;

  for (const row of rows) {
    const lat = parseCoordinate(row[latColIndex]);
    const lng = parseCoordinate(row[lngColIndex]);
    const valid =
      lat != null && lng != null && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;

    if (!valid) {
      skippedCount += 1;
      continue;
    }

    const properties: Record<string, string> = {};
    headers.forEach((header, index) => {
      properties[header.trim() || `컬럼${index + 1}`] = row[index] ?? "";
    });

    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lng, lat] },
      properties,
    });
  }

  return {
    featureCollection: { type: "FeatureCollection", features },
    skippedCount,
  };
}
