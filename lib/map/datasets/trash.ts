import type { DetailFieldsSchemaFor } from "@/components/map/data/detail-fields";
import type { DataLayerDef } from "./types";

/** public/data/trash.geojson의 feature properties (tools/data-builder/build-trash.ts).
 *  전국 데이터라 비어 있는 필드가 흔하다 — 키가 빠지는 게 아니라 빈 문자열로 온다. */
interface TrashProperties {
  name: string;
  kind: string;
  roadAddress: string;
  parcelAddress: string;
  detailPosition: string;
  managingOrg: string;
  managingPhone: string;
  baseDate: string;
}

// lucide-react "trash-2" 아이콘 (viewBox 24x24)에서 추출한 path — node_modules/lucide-react
// dist/esm/icons/trash-2.mjs. festival.ts/wifi.ts/toilet.ts와 같은 이유로 문자열만 갖고 있는다.
const TRASH_ICON_PATHS = [
  "M10 11v6",
  "M14 11v6",
  "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",
  "M3 6h18",
  "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
];

export const trashLayer: DataLayerDef = {
  id: "trash",
  label: "전국 공공 휴지통",
  color: "#64748b",
  icon: { paths: TRASH_ICON_PATHS },
  source: {
    kind: "geojson",
    url: "/data/trash.geojson",
    cluster: { radius: 50, maxZoom: 17 },
  },
  detail: {
    titleKey: "name",
    hiddenKeys: ["parcelAddress", "baseDate"],
    overrides: {
      kind: { label: "휴지통종류" },
      roadAddress: { label: "주소" },
      detailPosition: { label: "세부위치" },
      managingOrg: { label: "관리기관" },
      managingPhone: { label: "관리기관 전화번호" },
    },
    links: [
      {
        label: "전화",
        href: (properties) => {
          const { managingPhone } = properties as unknown as TrashProperties;
          return managingPhone ? `tel:${managingPhone}` : "";
        },
      },
    ],
    popupFields: ["kind", "roadAddress", "detailPosition"],
  } satisfies DetailFieldsSchemaFor<TrashProperties>,
  attribution: {
    name: "전국휴지통표준데이터",
    url: "https://www.data.go.kr/data/15129450/standard.do",
    license: "공공누리",
  },
};
