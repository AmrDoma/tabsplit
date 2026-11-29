import { createWorker } from "tesseract.js";

export async function recognizeReceiptImageFile(file: Blob): Promise<string> {
  const worker = await createWorker("eng");
  try {
    const { data } = await worker.recognize(file);
    return data.text;
  } finally {
    await worker.terminate();
  }
}

export function generateSampleReceiptBlob(): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = 620;
    canvas.height = 420;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("Canvas 2D context unavailable."));
      return;
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#111111";
    ctx.font = "24px monospace";
    const lines = [
      "CAIRO KITCHEN ZAMALEK",
      "2x Chicken Shawarma 290.00",
      "1x Fattah Bowl 225.00",
      "1x Fresh Mango Juice 95.00",
      "1x Shared Hummus Plate 120.00",
      "Subtotal: 730.00",
      "12% Service: 87.60",
    ];
    lines.forEach((line, idx) => {
      ctx.fillText(line, 32, 56 + idx * 46);
    });
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Could not encode sample receipt image."));
      }
    }, "image/png");
  });
}
