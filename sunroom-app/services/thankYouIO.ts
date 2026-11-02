// NATIVE half of the thank-you letter's platform work (web: thankYouIO.web.ts).
// Images go through expo-image-manipulator instead of a canvas, and the letter
// goes out through the Mail app with the customer already in To and the PDF
// attached, which a browser cannot do.
import { File, Paths } from "expo-file-system";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as MailComposer from "expo-mail-composer";
import * as Sharing from "expo-sharing";
import { Image } from "react-native";

// Any image the app can show, as a JPEG cropped (cover) to `ratio`, so the two
// pictures are the same size side by side.
export async function jpegAt(url: string, ratio: number, maxW = 1600): Promise<Uint8Array> {
  const src = await manipulateAsync(url, []);
  const srcRatio = src.width / src.height;
  let width = src.width, height = src.height, originX = 0, originY = 0;
  if (srcRatio > ratio) { width = src.height * ratio; originX = (src.width - width) / 2; }
  else { height = src.width / ratio; originY = (src.height - height) / 2; }
  const out = await manipulateAsync(
    src.uri,
    [{ crop: { originX, originY, width, height } }, { resize: { width: Math.min(maxW, width) } }],
    { compress: 0.88, format: SaveFormat.JPEG },
  );
  return new File(out.uri).bytes();
}

export function ratioOf(url: string): Promise<number> {
  return new Promise((resolve, reject) => Image.getSize(url, (w, h) => resolve(w / h), reject));
}

/** Mail with the customer in To and the PDF attached; no Mail account set up
 *  on the iPad falls back to the share sheet. Never "downloaded" here. */
export async function emailThankYou(
  bytes: Uint8Array,
  filename: string,
  customerEmail: string,
): Promise<"shared" | "cancelled" | "downloaded"> {
  const file = new File(Paths.cache, filename);
  file.create({ overwrite: true });
  file.write(bytes);
  if (await MailComposer.isAvailableAsync()) {
    const r = await MailComposer.composeAsync({
      recipients: customerEmail ? [customerEmail] : [],
      subject: "Thank you from your sunroom team",
      body: "Thank you again! Your before and after is attached.",
      attachments: [file.uri],
    });
    return r.status === MailComposer.MailComposerStatus.CANCELLED ? "cancelled" : "shared";
  }
  await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
  return "shared";
}
