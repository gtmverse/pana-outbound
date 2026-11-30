import { buildImagePdf, dataUrlToBytes } from "./imagePdf";

// jsdom's Blob has no arrayBuffer(); read it the old way.
function pdfText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const buf = new Uint8Array(reader.result as ArrayBuffer);
      resolve(Array.from(buf, (b) => String.fromCharCode(b)).join(""));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

// Not a real JPEG; the writer only embeds the bytes, so any payload checks the structure.
const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

describe("buildImagePdf", () => {
  it("writes one page per image with a valid cross-reference table", async () => {
    const page = { jpeg: fakeJpeg, pixelWidth: 864, pixelHeight: 1152, pageWidth: 216, pageHeight: 288 };
    const text = await pdfText(buildImagePdf([page, page]));

    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Count 2");
    expect(text).toContain("/MediaBox [0 0 216 288]");

    // Every xref offset must point at the start of "<id> 0 obj".
    const xrefAt = Number(text.match(/startxref\n(\d+)/)![1]);
    const rows = text.slice(xrefAt).split("\n").slice(3, 3 + 8);
    rows.forEach((row, i) => {
      const offset = Number(row.slice(0, 10));
      expect(text.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
  });

  it("decodes a base64 data URL to bytes", () => {
    expect(Array.from(dataUrlToBytes("data:image/jpeg;base64,AQID"))).toEqual([1, 2, 3]);
  });
});
