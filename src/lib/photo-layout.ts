export type PhotoPaper = "A4" | "4 × 6 in" | "A5" | "Letter";

export type PhotoSheetLayout = {
  width: number;
  height: number;
  columns: number;
  rows: number;
  capacity: number;
};

const pointsPerMillimetre = 72 / 25.4;

const paperDimensions: Record<PhotoPaper, [number, number]> = {
  A4: [210, 297],
  "4 × 6 in": [101.6, 152.4],
  A5: [148, 210],
  Letter: [215.9, 279.4],
};

export function getPhotoSheetLayout(count: number, photoSizeMm: { width: number; height: number }, paper: PhotoPaper): PhotoSheetLayout {
  const [paperWidthMm, paperHeightMm] = paperDimensions[paper];
  const width = paperWidthMm * pointsPerMillimetre;
  const height = paperHeightMm * pointsPerMillimetre;
  const margin = paper === "4 × 6 in" ? 10 : count > 16 ? 12 : 30;
  const gap = paper === "4 × 6 in" ? 6 : count > 16 ? 5 : 12;
  const photoWidth = photoSizeMm.width * pointsPerMillimetre;
  const photoHeight = photoSizeMm.height * pointsPerMillimetre;
  const columns = Math.max(0, Math.floor((width - margin * 2 + gap) / (photoWidth + gap)));
  const rows = Math.max(0, Math.floor((height - margin * 2 + gap) / (photoHeight + gap)));
  return { width, height, columns, rows, capacity: columns * rows };
}
