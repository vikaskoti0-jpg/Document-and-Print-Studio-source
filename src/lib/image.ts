export type Crop = { x: number; y: number; width: number; height: number };

export function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("This image could not be opened."));
    image.src = source;
  });
}

export async function detectDocumentCrop(source: string): Promise<Crop> {
  const image = await loadImage(source);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 900 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Image processing is unavailable in this browser.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  const corner = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    return [data[offset], data[offset + 1], data[offset + 2]];
  };
  const background = corner(2, 2);
  const threshold = 38;
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 450));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const offset = (y * width + x) * 4;
      const distance = Math.abs(data[offset] - background[0])
        + Math.abs(data[offset + 1] - background[1])
        + Math.abs(data[offset + 2] - background[2]);
      if (distance > threshold) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  if (right < 0 || left / width > 0.25 || top / height > 0.25
    || (width - right) / width > 0.25 || (height - bottom) / height > 0.25) {
    return { x: 0, y: 0, width: 100, height: 100 };
  }
  const padding = 2;
  const x = Math.max(0, left - padding);
  const y = Math.max(0, top - padding);
  const cropRight = Math.min(width, right + padding);
  const cropBottom = Math.min(height, bottom + padding);
  return {
    x: (x / width) * 100,
    y: (y / height) * 100,
    width: ((cropRight - x) / width) * 100,
    height: ((cropBottom - y) / height) * 100,
  };
}

export async function cropToAspect(source: string, aspect: number, current: Crop = { x: 0, y: 0, width: 100, height: 100 }): Promise<Crop> {
  const image = await loadImage(source);
  let width = current.width / 100 * image.naturalWidth;
  let height = current.height / 100 * image.naturalHeight;
  if (width / height > aspect) width = height * aspect;
  else height = width / aspect;
  const centerX = current.x / 100 * image.naturalWidth + current.width / 200 * image.naturalWidth;
  const centerY = current.y / 100 * image.naturalHeight + current.height / 200 * image.naturalHeight;
  const x = Math.max(0, Math.min(image.naturalWidth - width, centerX - width / 2));
  const y = Math.max(0, Math.min(image.naturalHeight - height, centerY - height / 2));
  return {
    x: x / image.naturalWidth * 100,
    y: y / image.naturalHeight * 100,
    width: width / image.naturalWidth * 100,
    height: height / image.naturalHeight * 100,
  };
}

export async function rotateImage(source: string, direction: "left" | "right"): Promise<string> {
  const image = await loadImage(source);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalHeight;
  canvas.height = image.naturalWidth;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image processing is unavailable in this browser.");
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(direction === "left" ? -Math.PI / 2 : Math.PI / 2);
  context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
  return canvas.toDataURL(source.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png", 0.94);
}

export async function removeFlatBackground(source: string): Promise<string> {
  const image = await loadImage(source);
  const scale = Math.min(1, 2800 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Image processing is unavailable in this browser.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data, width, height } = imageData;
  const sample = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    return [data[offset], data[offset + 1], data[offset + 2]];
  };
  const corners = [sample(0, 0), sample(width - 1, 0), sample(0, height - 1), sample(width - 1, height - 1)];
  const background = [0, 1, 2].map((channel) => Math.round(corners.reduce((sum, corner) => sum + corner[channel], 0) / corners.length));
  const matches = (offset: number) => Math.abs(data[offset] - background[0])
    + Math.abs(data[offset + 1] - background[1])
    + Math.abs(data[offset + 2] - background[2]) < 105;
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const enqueueIfBackground = (pixel: number) => {
    const offset = pixel * 4;
    if (data[offset + 3] === 0 || !matches(offset)) return;
    data[offset + 3] = 0;
    queue[tail] = pixel;
    tail += 1;
  };
  for (let x = 0; x < width; x += 1) {
    enqueueIfBackground(x);
    if (height > 1) enqueueIfBackground((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueueIfBackground(y * width);
    if (width > 1) enqueueIfBackground(y * width + width - 1);
  }
  while (head < tail) {
    const pixel = queue[head];
    head += 1;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    if (x > 0) enqueueIfBackground(pixel - 1);
    if (x + 1 < width) enqueueIfBackground(pixel + 1);
    if (y > 0) enqueueIfBackground(pixel - width);
    if (y + 1 < height) enqueueIfBackground(pixel + width);
  }
  context.putImageData(imageData, 0, 0);
  return canvas.toDataURL("image/png");
}

export async function renderImage(
  source: string,
  crop: Crop,
  options: { brightness?: number; contrast?: number; grayscale?: boolean; background?: string } = {},
  type = "image/png",
  outputSize?: { width: number; height: number },
): Promise<string> {
  const image = await loadImage(source);
  const canvas = document.createElement("canvas");
  const sx = (crop.x / 100) * image.naturalWidth;
  const sy = (crop.y / 100) * image.naturalHeight;
  const sw = (crop.width / 100) * image.naturalWidth;
  const sh = (crop.height / 100) * image.naturalHeight;
  canvas.width = Math.max(1, Math.round(outputSize?.width ?? sw));
  canvas.height = Math.max(1, Math.round(outputSize?.height ?? sh));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image processing is unavailable in this browser.");
  if (options.background) {
    context.fillStyle = options.background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.filter = `brightness(${options.brightness ?? 100}%) contrast(${options.contrast ?? 100}%)${options.grayscale ? " grayscale(1)" : ""}`;
  context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type, 0.94);
}

export function downloadDataUrl(dataUrl: string, name: string): void {
  const anchor = document.createElement("a");
  anchor.href = dataUrl;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const encoded = dataUrl.split(",")[1];
  if (!encoded) throw new Error("The generated image is invalid.");
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("File could not be read."));
    reader.onerror = () => reject(new Error("File could not be read."));
    reader.readAsDataURL(file);
  });
}
