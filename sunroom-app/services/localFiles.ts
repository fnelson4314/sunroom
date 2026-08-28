import { Directory, File, Paths } from "expo-file-system";

/**
 * The two things the app does with local files, kept in ONE module so that
 * `expo-file-system` is imported in exactly one place.
 *
 * That matters: this file has a `.web.ts` twin, so Metro resolves the web build
 * to the stub and the native module never enters the web bundle. It used to be
 * imported directly by `offlineQueue.ts` and `quote.tsx`, which pulled a native
 * module into the web app to do nothing at all — a platform check inside a
 * function does not keep a module out of a bundle, only a platform FILE does.
 */

/**
 * Copy a captured photo somewhere the OS will not reclaim, and return the new
 * URI. A camera capture lands in `Paths.cache`, which is exactly the directory
 * emptied under storage pressure — and the photo is the one input a rep cannot
 * re-enter from a kitchen table an hour later.
 */
export async function persistPhoto(
  uri: string,
  name: string,
): Promise<string> {
  if (!uri || !uri.startsWith("file://")) return uri;
  try {
    const dir = new Directory(Paths.document, "offline-photos");
    dir.create({ intermediates: true, idempotent: true });
    const dest = new File(dir, `${name}.jpg`);
    new File(uri).copy(dest);
    return dest.uri;
  } catch (e) {
    // Keeping the original URI is still better than dropping the work: the
    // flush usually runs minutes later, long before any cache eviction.
    console.warn("Could not copy the photo out of the cache:", e);
    return uri;
  }
}

/**
 * Read a local image as a data URI, for embedding in the quote PDF.
 *
 * Through the file system rather than `fetch(file://)`: on the offline path this
 * is the only image the quote has, and the PDF is the entire deliverable.
 */
export async function localImageDataUri(uri: string): Promise<string> {
  if (!uri.startsWith("file://")) return "";
  try {
    const b64 = await new File(uri).base64();
    return b64 ? `data:image/jpeg;base64,${b64}` : "";
  } catch (e) {
    console.warn("Could not read the local photo:", e);
    return "";
  }
}
