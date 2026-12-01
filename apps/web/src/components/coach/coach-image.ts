import { imageOutcomeOf, type ImageOutcome } from "./coach-view";
import { fitSize, IMAGE_MAX_BYTES } from "./image-fit";

const canvasBlob = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * The image as it is sent: drawn at a size that reads well and is small enough to send, as a PNG, which keeps the edges of print, and as a JPEG when a PNG would be too large (a photograph). An image the browser cannot
 * open is null. Nothing is kept of it.
 */
export async function imageToSend(file: Blob): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    const { width, height } = fitSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    // A screenshot with a transparent edge is drawn on white, which is what it looks like to the eye.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const png = await canvasBlob(canvas, "image/png");
    if (png && png.size <= IMAGE_MAX_BYTES) return png;
    return await canvasBlob(canvas, "image/jpeg", 0.85);
  } finally {
    bitmap.close();
  }
}

/** Reads the words out of an image with the coach, and says in one line why when it cannot: the image is not kept anywhere. */
export async function readImage(file: Blob, resumes: string): Promise<ImageOutcome> {
  const prepared = await imageToSend(file);
  if (!prepared) return { ok: false, notice: "Couldn't read that image." };
  if (prepared.size > IMAGE_MAX_BYTES) return { ok: false, notice: "That image is too large." };
  const form = new FormData();
  form.set("image", prepared, prepared.type === "image/jpeg" ? "image.jpg" : "image.png");
  try {
    const response = await fetch("/api/coach/image", { method: "POST", body: form });
    return imageOutcomeOf(response.status, await response.json().catch(() => null), resumes);
  } catch {
    return { ok: false, notice: "Couldn't read that image. Try again." };
  }
}
