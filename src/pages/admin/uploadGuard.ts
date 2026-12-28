// Upload guards shared by admin pages. The browser-reported file.type
// and the file extension are attacker-controlled, so the actual bytes
// are sniffed. SVG is rejected outright: it is XML that can carry
// script, and it would be served from the public media bucket.

const head = async (file: File, bytes = 16): Promise<Uint8Array> =>
  new Uint8Array(await file.slice(0, bytes).arrayBuffer());

const startsWith = (b: Uint8Array, sig: number[], offset = 0) =>
  sig.every((v, i) => b[offset + i] === v);

const ascii = (b: Uint8Array, text: string, offset = 0) =>
  [...text].every((ch, i) => b[offset + i] === ch.charCodeAt(0));

/** Raster image types we accept, by magic bytes. Returns ext or null. */
export const sniffRasterImage = async (file: File): Promise<string | null> => {
  const b = await head(file);
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "jpg";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (ascii(b, "GIF8")) return "gif";
  if (ascii(b, "RIFF") && ascii(b, "WEBP", 8)) return "webp";
  if (ascii(b, "ftyp", 4) && (ascii(b, "avif", 8) || ascii(b, "avis", 8))) return "avif";
  return null;
};

export const isSvgUpload = (file: File): boolean =>
  file.type === "image/svg+xml" || /\.svg$/i.test(file.name);

/**
 * Validate a menu/category image upload. Returns an error message, or
 * the safe extension to store it under (never the user-supplied one).
 */
export const validateImageUpload = async (
  file: File,
  maxBytes: number,
): Promise<{ error: string } | { ext: string }> => {
  if (isSvgUpload(file)) {
    return { error: `${file.name}: SVG is not allowed (it can carry script). Use JPG, PNG, WebP, GIF or AVIF.` };
  }
  if (file.size === 0) return { error: `${file.name}: file is empty` };
  if (file.size > maxBytes) {
    return { error: `${file.name}: must be less than ${Math.round(maxBytes / (1024 * 1024))}MB` };
  }
  const ext = await sniffRasterImage(file);
  if (!ext) return { error: `${file.name}: not a real JPG/PNG/WebP/GIF/AVIF image` };
  return { ext };
};

/** Magic-byte check for the wider media library (video/docs too). */
export const sniffMediaKind = async (file: File): Promise<string | null> => {
  const image = await sniffRasterImage(file);
  if (image) return `image/${image === "jpg" ? "jpeg" : image}`;
  const b = await head(file);
  if (ascii(b, "%PDF")) return "application/pdf";
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return "application/zip"; // docx etc.
  if (startsWith(b, [0xd0, 0xcf, 0x11, 0xe0])) return "application/msword"; // legacy .doc
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
  if (ascii(b, "ftyp", 4)) return "video/mp4"; // mp4/mov family
  return null;
};
