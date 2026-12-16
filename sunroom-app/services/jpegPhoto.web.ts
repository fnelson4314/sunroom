// Web: the upload's own sniffImage check refuses a non-JPEG/PNG/WEBP photo,
// and a canvas re-encode would cost a big photo's memory for nothing.
export async function jpegPhoto(uri: string): Promise<string> {
  return uri;
}
