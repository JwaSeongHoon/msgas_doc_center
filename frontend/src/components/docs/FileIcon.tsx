import { File, FileImage, FileSpreadsheet, FileText, FileType2, Presentation, FileArchive, FileCode2 } from "lucide-react";

const MAP: Record<string, { Icon: typeof File; cls: string }> = {
  pdf: { Icon: FileType2, cls: "text-critical-500" },
  hwp: { Icon: FileText, cls: "text-secondary-500" },
  hwpx: { Icon: FileText, cls: "text-secondary-500" },
  doc: { Icon: FileText, cls: "text-primary-600" },
  docx: { Icon: FileText, cls: "text-primary-600" },
  xls: { Icon: FileSpreadsheet, cls: "text-success-600" },
  xlsx: { Icon: FileSpreadsheet, cls: "text-success-600" },
  csv: { Icon: FileSpreadsheet, cls: "text-success-600" },
  ppt: { Icon: Presentation, cls: "text-[#C55A11]" },
  pptx: { Icon: Presentation, cls: "text-[#C55A11]" },
  png: { Icon: FileImage, cls: "text-accent-500" },
  jpg: { Icon: FileImage, cls: "text-accent-500" },
  jpeg: { Icon: FileImage, cls: "text-accent-500" },
  gif: { Icon: FileImage, cls: "text-accent-500" },
  zip: { Icon: FileArchive, cls: "text-gray-500" },
  dwg: { Icon: FileCode2, cls: "text-gray-500" },
};
export function FileIcon({ ext, className = "h-5 w-5" }: { ext: string; className?: string }) {
  const m = MAP[ext?.toLowerCase()] ?? { Icon: File, cls: "text-gray-400" };
  return <m.Icon className={`${className} shrink-0 ${m.cls}`} aria-hidden />;
}
