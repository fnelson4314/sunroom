import { useEffect, useState } from "react";
import { Image, ImageStyle, StyleProp } from "react-native";

/**
 * An image that adopts the aspect ratio of whatever it actually loaded.
 *
 * A hardcoded ratio is wrong here: the render comes back at the SOURCE PHOTO's
 * ratio (gpt-image-2 preserves it), so it is 16:9 for one customer and 4:3 for
 * the next. Measured on a real session: both the house photo and its render
 * were 1.778, so a fixed 4:3 box letterboxed away a quarter of the height. And
 * the previous fixed-HEIGHT box cropped ~80% of the picture, which is what made
 * the images unreadable in the first place.
 *
 * 4:3 is only the placeholder until the real size arrives, so the layout does
 * not jump far on load.
 */
export default function RatioImage({
  uri,
  style,
  onError,
  accessibilityLabel,
}: {
  uri: string;
  style?: StyleProp<ImageStyle>;
  onError?: () => void;
  accessibilityLabel?: string;
}) {
  const [ratio, setRatio] = useState(4 / 3);

  // Image.getSize, not the onLoad event: react-native-web's onLoad payload does
  // not carry source.width/height (verified against the running app — the box
  // stayed at the 4:3 placeholder), while getSize is implemented on both web
  // and native. Failure just leaves the placeholder ratio in place.
  useEffect(() => {
    if (!uri) return;
    let alive = true;
    Image.getSize(
      uri,
      (w, h) => {
        if (alive && w && h) setRatio(w / h);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [uri]);

  return (
    <Image
      source={{ uri }}
      style={[style, { aspectRatio: ratio }]}
      resizeMode="contain"
      onError={onError}
      accessibilityLabel={accessibilityLabel}
    />
  );
}
