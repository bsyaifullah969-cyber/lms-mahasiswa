import { inflateRawSync } from "zlib";

/**
 * Ekstraksi teks ringan dari file laporan (TXT, MD, CSV, JSON, DOCX, PDF)
 * untuk disimpan sebagai referensi koreksi Essay berbasis Gemini AI.
 */
export function extractTextFromBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): string {
  const lowerName = fileName.toLowerCase();
  const maxLen = 24000;

  try {
    // 1. Plain text / Markdown / CSV / JSON / HTML
    if (
      mimeType.startsWith("text/") ||
      /\.(txt|md|csv|json|xml|html|htm|sql|js|ts|py|java|c|cpp)$/i.test(lowerName)
    ) {
      return cleanText(buffer.toString("utf-8")).slice(0, maxLen);
    }

    // 2. DOCX (ZIP berisi word/document.xml)
    if (
      lowerName.endsWith(".docx") ||
      mimeType.includes("wordprocessingml.document")
    ) {
      const xml = extractZipEntryUtf8(buffer, "word/document.xml");
      if (xml) {
        const plain = xml
          .replace(/<\/w:p>/g, "\n")
          .replace(/<w:tab\/>/g, " ")
          .replace(/<[^>]+>/g, " ");
        return cleanText(decodeXmlEntities(plain)).slice(0, maxLen);
      }
    }

    // 3. PDF (ekstrak string teks dari operator Tj / TJ dan stream uncompressed)
    if (lowerName.endsWith(".pdf") || mimeType === "application/pdf") {
      const raw = buffer.toString("latin1");
      const chunks: string[] = [];

      // Ekstrak teks dalam tanda kurung (...) sebelum Tj atau TJ
      const parenRegex = /\(([^()\\]{2,300}|\\.|[^()]{2,300})\)\s*Tj/g;
      let m: RegExpExecArray | null;
      while ((m = parenRegex.exec(raw)) !== null) {
        chunks.push(unescapePdfString(m[1]));
        if (chunks.join(" ").length > maxLen) break;
      }

      // Coba juga array TJ: [(abc) -10 (def)] TJ
      if (chunks.length < 10) {
        const tjArrRegex = /\[([^\]]{2,800})\]\s*TJ/g;
        while ((m = tjArrRegex.exec(raw)) !== null) {
          const inner = m[1];
          const strMatches = inner.match(/\(([^()]*)\)/g);
          if (strMatches) {
            chunks.push(
              strMatches.map((s) => unescapePdfString(s.slice(1, -1))).join("")
            );
          }
          if (chunks.join(" ").length > maxLen) break;
        }
      }

      const combined = cleanText(chunks.join(" "));
      if (combined.length >= 40) {
        return combined.slice(0, maxLen);
      }
    }
  } catch {
    // Abaikan error parsing — file tetap terupload ke Google Drive
  }

  return "";
}

function cleanText(text: string): string {
  return text
    .replace(/\u0000/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function unescapePdfString(s: string): string {
  return s
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, " ")
    .replace(/\\t/g, " ")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\");
}

/**
 * Pembaca entry ZIP lokal ringan tanpa dependency eksternal untuk mengambil word/document.xml dari .docx
 */
function extractZipEntryUtf8(zip: Buffer, targetFileName: string): string | null {
  let offset = 0;
  while (offset + 30 < zip.length) {
    // Local file header signature: 0x04034b50
    if (zip.readUInt32LE(offset) !== 0x04034b50) break;
    const compressionMethod = zip.readUInt16LE(offset + 8);
    const compressedSize = zip.readUInt32LE(offset + 18);
    const fileNameLen = zip.readUInt16LE(offset + 26);
    const extraLen = zip.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const fileName = zip.toString("utf-8", nameStart, nameStart + fileNameLen);
    const dataStart = nameStart + fileNameLen + extraLen;
    const dataEnd = dataStart + compressedSize;

    if (fileName === targetFileName && compressedSize > 0 && dataEnd <= zip.length) {
      const slice = zip.subarray(dataStart, dataEnd);
      if (compressionMethod === 0) {
        return slice.toString("utf-8");
      }
      if (compressionMethod === 8) {
        return inflateRawSync(slice).toString("utf-8");
      }
      return null;
    }

    if (compressedSize === 0) {
      // Data descriptor fallback: cari signature berikutnya
      const nextSig = zip.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), dataStart);
      if (nextSig === -1) break;
      offset = nextSig;
    } else {
      offset = dataEnd;
    }
  }
  return null;
}
