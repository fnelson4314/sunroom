import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

/** How much of the screen the on-screen keyboard covers (0 when it is down),
 *  so a reply box can sit above it. iOS says so before it moves, Android
 *  after; the web never covers anything. */
export function useKeyboardHeight(): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (e) =>
      setH(e.endCoordinates?.height ?? 0),
    );
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setH(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return h;
}
