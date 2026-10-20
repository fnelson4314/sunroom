import { Platform } from "react-native";
import { fitProposalPages } from "@/utils/proposalPages";

// On web, expo-print falls back to printing the live app page (browser chrome,
// no background colors, the app's own buttons). Instead open a clean window with
// ONLY the quote HTML and print that — colors print via print-color-adjust and
// the base64 images embed reliably. Returns true if it handled the print.
export function openProposalWindow(): Window | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  const win = window.open("", "_blank", "width=900,height=1200");
  if (!win) throw new Error("The proposal window was blocked. Allow popups for this app and try again.");
  win.document.title = "Preparing proposal";
  win.document.body.textContent = "Preparing your proposal…";
  return win;
}

export async function printHtmlWeb(html: string, win: Window | null): Promise<boolean> {
  if (!win) return false;
  if (win.closed) throw new Error("The proposal window was closed. Please try again.");
  win.document.open();
  win.document.write(html);
  win.document.close();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all(Array.from(win.document.images, (img) => img.decode())),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Photo loading timed out")), 20000);
      }),
    ]);
  } catch {
    throw new Error("The proposal photos could not finish loading. Check your connection and try again.");
  } finally {
    clearTimeout(timeout);
  }
  if (win.closed) throw new Error("The proposal window was closed. Please try again.");
  fitProposalPages(win.document);
  win.focus();
  win.print();
  return true;
}


// PRINT ALL, from the session summary page (user, 2026-10-15). The print
// window has to be opened INSIDE the tap or the browser blocks it as a popup,
// but the quote it prints is built by the quote screen. So the summary page
// opens the window, parks it here and navigates to the quote, which takes it
// once its price is ready and prints into it. One slot: a second Print all
// replaces (and closes) an unclaimed first one.
let pending: Window | null = null;

export function setPendingPrint(w: Window | null) {
  if (pending && pending !== w && !pending.closed) pending.close();
  pending = w;
}

export function takePendingPrint(): Window | null {
  const w = pending;
  pending = null;
  return w && !w.closed ? w : null;
}
