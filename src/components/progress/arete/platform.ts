// Which kind of computer Arete's window is on, for words and examples only (paths, "when Windows starts").
// Read from the browser's own user agent, so it needs no call to the main process.
export const isMac = /Macintosh|Mac OS X/.test(navigator.userAgent)

