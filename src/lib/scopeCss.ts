// Used by vite.config.ts when it builds the window; pure, so it can be tested.

/**
 * The combined app shows Arete's own screens inside Progress (src/components/progress/). Arete's stylesheet was written
 * for a window of its own: its themes sit on :root and it styles body and plain elements. Here every rule is nested
 * under .arete-scope, so it styles only what's inside Progress's Arete sections: :root and body become the scope itself,
 * a theme becomes data-arete-theme on it, and @keyframes (which can't nest) stay at the top level.
 */
export function scopeAreteCss(css: string): string {
  const hoisted: string[] = [];
  const out = css
    .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, (m) => { hoisted.push(m); return ""; })
    .replace(/:root\[data-theme=(['"])(\w+)\1\]/g, "&[data-arete-theme='$2']")
    .replace(/:root/g, "&")
    .replace(/(^|\n)(\s*)html,\s*body,\s*#root\s*\{/g, "$1$2& {")
    .replace(/(^|\n)(\s*)body\s*\{/g, "$1$2& {");
  return `${hoisted.join("\n")}\n.arete-scope {\n${out}\n}\n`;
}
