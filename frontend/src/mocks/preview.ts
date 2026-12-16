/**
 * mock 미리보기 변환기. 실제 백엔드(BE-07)는 문서를 쪽 단위 이미지로 변환해 보관합니다.
 * mock은 문서 본문을 SVG 쪽 이미지로 그려서 같은 계약(쪽 URL 목록)을 흉내 냅니다.
 */
import { GRADE_LABEL } from "@/lib/api/types";
import type { DbDocument, DbVersion } from "./seed";

const PREVIEWABLE = ["pdf", "hwp", "hwpx", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "png", "jpg", "jpeg", "gif"];
export const isPreviewable = (ext: string) => PREVIEWABLE.includes(ext.toLowerCase());
const isImage = (ext: string) => ["png", "jpg", "jpeg", "gif"].includes(ext);
const isSlide = (ext: string) => ["ppt", "pptx"].includes(ext);
const isSheet = (ext: string) => ["xls", "xlsx", "csv"].includes(ext);

const LINES_PER_PAGE = 28;

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    if (!raw) {
      out.push("");
      continue;
    }
    let line = "";
    let w = 0;
    for (const ch of raw) {
      const cw = ch.charCodeAt(0) > 0x2e80 ? 2 : 1;
      if (w + cw > width) {
        out.push(line);
        line = "";
        w = 0;
      }
      line += ch;
      w += cw;
    }
    out.push(line);
  }
  return out;
}

export function previewPageCount(ext: string, content: string) {
  if (isImage(ext)) return 1;
  if (isSlide(ext)) return Math.max(1, content.split(/\n(?=\d+\.)/).length);
  if (isSheet(ext)) return 1;
  return Math.max(1, Math.ceil(wrap(content, 70).length / LINES_PER_PAGE));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const TYPE_COLOR: Record<string, string> = {
  pdf: "#E4002B",
  hwp: "#00A5E5",
  hwpx: "#00A5E5",
  doc: "#05507D",
  docx: "#05507D",
  xls: "#1E7B45",
  xlsx: "#1E7B45",
  csv: "#1E7B45",
  ppt: "#C55A11",
  pptx: "#C55A11",
  txt: "#555",
};

export function renderPreviewPage(doc: DbDocument, ver: DbVersion, page: number, viewer: string): string {
  const ext = doc.ext;
  const color = TYPE_COLOR[ext] ?? "#05507D";
  const font = `font-family="Pretendard, 'Noto Sans KR', 'Malgun Gothic', sans-serif"`;
  const watermark = `<text x="50%" y="50%" text-anchor="middle" fill="#05507D" fill-opacity="0.06" font-size="34" transform="rotate(-30 400 560)" ${font}>${esc(viewer)} · 미리보기 전용</text>`;
  if (isImage(ext)) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560" viewBox="0 0 800 560" role="img" aria-label="${esc(doc.name)} 미리보기">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe6f7"/><stop offset="1" stop-color="#eef7fb"/></linearGradient></defs>
<rect width="800" height="560" fill="url(#sky)"/>
<rect x="0" y="420" width="800" height="140" fill="#9aa5ad"/>
<rect x="120" y="200" width="160" height="220" rx="70" fill="#e8ecef" stroke="#7b8690" stroke-width="4"/>
<rect x="320" y="250" width="120" height="170" rx="50" fill="#e8ecef" stroke="#7b8690" stroke-width="4"/>
<rect x="480" y="300" width="220" height="120" fill="#d5dde2" stroke="#7b8690" stroke-width="4"/>
<path d="M280 330 H320 M440 360 H480" stroke="#E1A817" stroke-width="10"/>
<text x="24" y="40" font-size="22" fill="#05507D" ${font}>${esc(doc.name)}</text>
<text x="24" y="540" font-size="16" fill="#fff" ${font}>${esc(ver.content.slice(0, 60))}</text>
</svg>`;
  }
  if (isSlide(ext)) {
    const slides = ver.content.split(/\n(?=\d+\.)/);
    const body = slides[page - 1] ?? "";
    const lines = wrap(body, 56).slice(0, 12);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540" role="img" aria-label="${esc(doc.name)} ${page}쪽">
<rect width="960" height="540" fill="#fff"/><rect width="960" height="70" fill="${color}"/>
<text x="32" y="46" font-size="26" fill="#fff" ${font}>${esc(doc.name.replace(/\.[^.]+$/, ""))}</text>
<text x="928" y="46" font-size="18" fill="#fff" text-anchor="end" ${font}>${page} / ${slides.length}</text>
${lines.map((l, i) => `<text x="48" y="${130 + i * 34}" font-size="${i === 0 ? 26 : 20}" fill="#1f2a33" ${font}>${esc(l)}</text>`).join("")}
<text x="32" y="520" font-size="14" fill="#888" ${font}>${GRADE_LABEL[doc.grade]} · v${ver.no}</text>
${watermark}</svg>`;
  }
  if (isSheet(ext)) {
    const rows = ver.content.split("\n").filter(Boolean).slice(0, 18);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="${80 + rows.length * 30}" viewBox="0 0 900 ${80 + rows.length * 30}" role="img" aria-label="${esc(doc.name)} 시트">
<rect width="100%" height="100%" fill="#fff"/><rect width="900" height="36" fill="${color}"/>
<text x="12" y="24" font-size="16" fill="#fff" ${font}>${esc(doc.name)} · Sheet1</text>
${rows
  .map(
    (r, i) => `<rect x="0" y="${44 + i * 30}" width="900" height="30" fill="${i % 2 ? "#f5f8fa" : "#fff"}" stroke="#dde3e8"/>
<text x="8" y="${64 + i * 30}" font-size="13" fill="#999" ${font}>${i + 1}</text>
<text x="44" y="${64 + i * 30}" font-size="14" fill="#1f2a33" ${font}>${esc(r.slice(0, 90))}</text>`,
  )
  .join("")}
${watermark}</svg>`;
  }
  const lines = wrap(ver.content, 70);
  const pageLines = lines.slice((page - 1) * LINES_PER_PAGE, page * LINES_PER_PAGE);
  const total = Math.max(1, Math.ceil(lines.length / LINES_PER_PAGE));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1131" viewBox="0 0 800 1131" role="img" aria-label="${esc(doc.name)} ${page}쪽">
<rect width="800" height="1131" fill="#fff"/>
<rect x="0" y="0" width="800" height="8" fill="${color}"/>
<text x="60" y="60" font-size="13" fill="${color}" ${font}>${ext.toUpperCase()} · ${esc(doc.name)}</text>
<text x="740" y="60" font-size="13" fill="#E4002B" text-anchor="end" ${font}>${GRADE_LABEL[doc.grade]}</text>
<line x1="60" y1="76" x2="740" y2="76" stroke="#dde3e8"/>
${pageLines.map((l, i) => `<text x="60" y="${120 + i * 34}" font-size="${i === 0 && page === 1 ? 24 : 17}" fill="#1f2a33" ${font}>${esc(l)}</text>`).join("")}
<text x="400" y="1100" font-size="13" fill="#888" text-anchor="middle" ${font}>- ${page} / ${total} -</text>
${watermark}</svg>`;
}
