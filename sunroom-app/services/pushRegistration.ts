/**
 * WHICH ACCOUNT THIS DEVICE NOTIFIES (user, 2026-12-15: a manager gets "a
 * notification bar on his phone, just like regular notifications from other
 * apps" when a rep writes). The backend pushes a rep's message to every device
 * registered to a manager (app/routers/messages.py), and to no one else.
 *
 * A manager's device asks for permission once and registers. Anyone else's
 * device registers only if permission was already given, and never asks: the
 * point is that a shared iPad stops getting the last manager's banners as soon
 * as a rep signs in on it (a token belongs to the account that registered it
 * last). Signing out unregisters, while the session can still say who it is.
 */
import { removePushToken, savePushToken } from "@/services/api";
import { pushToken } from "@/services/notify";
import { Platform } from "react-native";

let registered: string | null = null;

export async function registerDevice(isAdmin: boolean): Promise<void> {
  if (Platform.OS === "web") return;
  const token = await pushToken(isAdmin);
  if (!token) return;
  await savePushToken(token, Platform.OS);
  registered = token;
}

export async function unregisterDevice(): Promise<void> {
  const token = registered;
  registered = null;
  if (token) await removePushToken(token).catch(() => {});
}
