// 5.19 Which kind of computer Praxis's page is on, from the browser's own user agent (no call to the app needed), for
// the words and keys it shows: "Ctrl+K" or "⌘K", "this PC" or "this Mac", a C:\ or a ~/ example.
import { desktopKeys, osFromUserAgent } from "../domain/desktopKeys";

export const isMac = typeof navigator !== "undefined" && osFromUserAgent(navigator.userAgent) === "mac";
export const keys = desktopKeys(isMac ? "mac" : "other");
