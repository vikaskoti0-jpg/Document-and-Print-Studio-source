import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { dataUrlToBytes, loadImage, renderImage } from "./image";
import { getPhotoSheetLayout, type PhotoPaper } from "./photo-layout";

export async function imagesToPdf(images: string[], pageSize: "A4" | "A5" | "Letter" | "Legal" = "A4"): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const dimensions = pageSize === "A4" ? [595.28, 841.89]
    : pageSize === "A5" ? [419.53, 595.28]
      : pageSize === "Legal" ? [612, 1008] : [612, 792];
  for (const source of images) {
    const page = pdf.addPage(dimensions as [number, number]);
    const image = await loadImage(source);
    const embeddable = source.startsWith("data:image/jpeg") || source.startsWith("data:image/png")
      ? source
      : await renderImage(source, { x: 0, y: 0, width: 100, height: 100 }, {}, "image/jpeg");
    const embedded = embeddable.startsWith("data:image/jpeg")
      ? await pdf.embedJpg(dataUrlToBytes(embeddable))
      : await pdf.embedPng(dataUrlToBytes(embeddable));
    const margin = 28;
    const scale = Math.min((page.getWidth() - margin * 2) / image.naturalWidth, (page.getHeight() - margin * 2) / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    page.drawImage(embedded, { x: (page.getWidth() - width) / 2, y: (page.getHeight() - height) / 2, width, height });
  }
  return pdf.save();
}

export async function mergePdfFiles(files: File[]): Promise<Uint8Array> {
  const output = await PDFDocument.create();
  for (const file of files) {
    const source = await PDFDocument.load(await file.arrayBuffer());
    const pages = await output.copyPages(source, source.getPageIndices());
    pages.forEach((page) => output.addPage(page));
  }
  return output.save();
}

export async function splitPdf(file: File, selectedPages?: number[]): Promise<Uint8Array> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const output = await PDFDocument.create();
  const indices = selectedPages ?? [0];
  const pages = await output.copyPages(source, indices.filter((index) => index >= 0 && index < source.getPageCount()));
  pages.forEach((page) => output.addPage(page));
  if (pages.length === 0) throw new Error("The PDF does not contain any selected pages.");
  return output.save();
}

export async function createPhotoSheet(
  photo: string,
  count: number,
  sizeMm: { width: number; height: number },
  paper: PhotoPaper = "A4",
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const layout = getPhotoSheetLayout(count, sizeMm, paper);
  const page = pdf.addPage([layout.width, layout.height]);
  const embedded = photo.startsWith("data:image/jpeg")
    ? await pdf.embedJpg(dataUrlToBytes(photo))
    : await pdf.embedPng(dataUrlToBytes(photo));
  const width = sizeMm.width * 72 / 25.4;
  const height = sizeMm.height * 72 / 25.4;
  const margin = paper === "4 × 6 in" ? 10 : count > 16 ? 12 : 30;
  const gap = paper === "4 × 6 in" ? 6 : count > 16 ? 5 : 12;
  const columns = layout.columns;
  const rows = Math.ceil(count / columns);
  const totalHeight = rows * height + Math.max(0, rows - 1) * gap;
  if (!Number.isInteger(count) || count < 1 || count > 100 || count > layout.capacity
    || width > page.getWidth() - margin * 2 || totalHeight > page.getHeight() - margin * 2) {
    throw new Error(`This photo size and copy count do not fit on ${paper}. Choose fewer photos or a larger paper size.`);
  }
  let yTop = Math.max(margin, (page.getHeight() - totalHeight) / 2);
  for (let index = 0; index < count; index += 1) {
    const row = Math.floor(index / columns);
    const column = index % columns;
    const rowCount = Math.min(columns, count - row * columns);
    const rowWidth = rowCount * width + Math.max(0, rowCount - 1) * gap;
    const x = (page.getWidth() - rowWidth) / 2 + column * (width + gap);
    const y = page.getHeight() - yTop - height;
    page.drawImage(embedded, { x, y, width, height });
    const marks = 3;
    const color = rgb(0.65, 0.69, 0.75);
    page.drawLine({ start: { x: x - marks, y }, end: { x: x + 2, y }, color, thickness: 0.4 });
    page.drawLine({ start: { x, y: y - marks }, end: { x, y: y + 2 }, color, thickness: 0.4 });
    page.drawLine({ start: { x: x + width - 2, y: y + height }, end: { x: x + width + marks, y: y + height }, color, thickness: 0.4 });
    page.drawLine({ start: { x: x + width, y: y + height - 2 }, end: { x: x + width, y: y + height + marks }, color, thickness: 0.4 });
    if (column === rowCount - 1) yTop += height + gap;
  }
  return pdf.save();
}

export async function createIdCardArrangement(front?: string, back?: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const cards = [front, back].filter((value): value is string => Boolean(value));
  const cardWidth = cards.length > 1 ? 224 : 280;
  const gap = 20;
  const totalWidth = cards.length * cardWidth + Math.max(0, cards.length - 1) * gap;
  for (const [index, source] of cards.entries()) {
    const image = await loadImage(source);
    const embeddable = source.startsWith("data:image/jpeg") || source.startsWith("data:image/png")
      ? source
      : await renderImage(source, { x: 0, y: 0, width: 100, height: 100 }, {}, "image/jpeg");
    const embedded = embeddable.startsWith("data:image/jpeg")
      ? await pdf.embedJpg(dataUrlToBytes(embeddable))
      : await pdf.embedPng(dataUrlToBytes(embeddable));
    const scale = Math.min(cardWidth / image.naturalWidth, 150 / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    const x = (page.getWidth() - totalWidth) / 2 + index * (cardWidth + gap) + (cardWidth - width) / 2;
    const y = 560 + (150 - height) / 2;
    page.drawText(index === 0 ? (cards.length > 1 ? "FRONT SIDE" : "DOCUMENT SIDE") : "BACK SIDE", {
      x: (page.getWidth() - totalWidth) / 2 + index * (cardWidth + gap),
      y: 536,
      size: 9,
      font,
      color: rgb(0.35, 0.4, 0.49),
    });
    page.drawImage(embedded, { x, y, width, height });
    page.drawRectangle({ x, y, width, height, borderColor: rgb(0.82, 0.85, 0.89), borderWidth: 0.5 });
  }
  return pdf.save();
}

export function downloadPdf(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
