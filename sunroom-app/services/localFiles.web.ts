/**
 * Web twin of `localFiles.ts`. Same exports, no `expo-file-system`.
 *
 * The browser has no file system to copy into and no file:// URIs to read: a
 * captured photo there is already a blob/data URI held by the page, and the
 * quote's existing `fetch` path reads it fine. Metro resolves this file for
 * web, which is what keeps a native module out of the web bundle entirely.
 */

/** Nothing to copy — a web capture is already held by the page. */
export async function persistPhoto(uri: string, _name: string): Promise<string> {
  return uri;
}

/** No file:// URIs on web; the caller falls back to fetch(). */
export async function localImageDataUri(_uri: string): Promise<string> {
  return "";
}
