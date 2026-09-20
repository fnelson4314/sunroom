/**
 * Hand the rep a PDF file. Web twin.
 *
 * A platform FILE, not a `Platform.OS` check: Metro resolves `require` calls
 * statically, so a runtime branch still ships `expo-file-system` and
 * `expo-sharing` into the web bundle. Same reason `localFiles.web.ts` and
 * `notify.web.ts` exist — measured at 6.37MB -> 5.94MB when those were split.
 */
export async function savePdf(bytes: Uint8Array, filename: string): Promise<void> {
  // A fresh ArrayBuffer copy: `bytes.buffer` can be a view into a larger pool,
  // and handing that to Blob writes the whole pool into the file.
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoked on the next tick, not immediately: Safari cancels a download whose
  // object URL is released in the same task as the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
