/**
 * Hand the rep a PDF file. Native twin — see `savePdf.web.ts` for why this is a
 * separate FILE rather than a `Platform.OS` branch.
 *
 * Same `expo-file-system` API `localFiles.ts` uses (Directory/File/Paths), and
 * the same reasoning about WHERE: `Paths.document`, never `Paths.cache`, which
 * is the directory the OS empties under storage pressure. A signed contract is
 * not a scratch file.
 */
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

export async function savePdf(bytes: Uint8Array, filename: string): Promise<void> {
  const dest = new File(Paths.document, filename);
  dest.create({ overwrite: true });
  dest.write(bytes);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(dest.uri, {
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
    });
  }
}
