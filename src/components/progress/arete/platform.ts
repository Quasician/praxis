// Which kind of computer Arete's window is on, for words and examples only (paths, "when Windows starts").
// Read from the browser's own user agent, so it needs no call to the main process.
export const isMac = /Macintosh|Mac OS X/.test(navigator.userAgent)

/** What the computer is called in sentences: "this PC" on Windows, "this Mac" on a Mac. */
export const thisComputer = isMac ? 'this Mac' : 'this PC'
