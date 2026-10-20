// Put the appointment's photos on the DEVICE (user, 2026-10-15). A web page
// cannot write into the iPad's Photos app on its own, so:
//
//   - where the browser can share files (iPad / iPhone Safari, Edge on some
//     Surfaces), ONE share sheet with every photo: "Save N Images" puts them
//     in Photos;
//   - everywhere else each photo downloads (a Surface's Downloads folder).
//
// THE SHARE MUST BE CALLED INSIDE THE TAP. Safari drops navigator.share() once
// the click's activation has expired, and fetching several photos takes longer
// than that. So the sheet fetches them into Files when it OPENS
// (photosToFiles) and the button only hands over what is already in memory.

export async function photosToFiles(urls: string[]): Promise<File[]> {
  const out: File[] = [];
  for (let i = 0; i < urls.length; i++) {
    try {
      const blob = await (await fetch(urls[i])).blob();
      const ext = blob.type.includes("png") ? "png" : blob.type.includes("webp") ? "webp" : "jpg";
      out.push(new File([blob], `photo-${i + 1}.${ext}`, { type: blob.type || "image/jpeg" }));
    } catch {
      // One unreachable photo should not stop the rest saving.
    }
  }
  return out;
}

export type SaveResult = "shared" | "downloaded" | "cancelled" | "none";

export async function saveFilesToDevice(files: File[]): Promise<SaveResult> {
  if (!files.length) return "none";
  const nav = typeof navigator !== "undefined" ? (navigator as Navigator & {
    canShare?: (d: { files: File[] }) => boolean;
  }) : null;
  if (nav?.share && nav.canShare?.({ files })) {
    try {
      await nav.share({ files });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
      // Fall through to downloads.
    }
  }
  for (const f of files) {
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return "downloaded";
}

/** Web: open the device camera (or picker) for ONE photo, as a data: uri. */
export function pickPhotoWeb(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "environment");
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => resolve(null);
      r.readAsDataURL(file);
    };
    input.click();
  });
}
