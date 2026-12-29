// Only read clipboard contents in response to an explicit paste gesture.
export function fromPaste(data) {
  if (!data) return { files: [], text: "" };
  const files = Array.from(data.files || []);
  if (!files.length) {
    for (const item of Array.from(data.items || [])) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  return { files, text: data.getData("text/plain") || "" };
}

function extension(type) {
  return ({
    "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp",
    "image/gif": "gif", "image/bmp": "bmp", "image/tiff": "tiff",
  })[type] || "bin";
}

export async function readClipboard(clipboard) {
  if (!clipboard?.read) throw new Error("Clipboard access is unavailable in this browser.");
  const items = await clipboard.read();
  const files = [];
  let text = "";
  for (const item of items) {
    // Prefer images to text/HTML representations of the same clipboard item.
    const image = item.types.includes("image/png")
      ? "image/png" : item.types.find(type => type.startsWith("image/"));
    if (image) {
      const blob = await item.getType(image);
      files.push(new File([blob], "clipboard-" + (files.length + 1) + "." + extension(image),
        { type: blob.type || image }));
    } else if (!text && item.types.includes("text/plain")) {
      text = await (await item.getType("text/plain")).text();
    }
  }
  return { files, text };
}
