/** Normalize TeX delimiters before Markdown consumes their backslashes.
 * Keep currency amounts from opening inline LaTeX spans.
 * Closing emphasis markers can immediately follow an amount, e.g. **$50**.
 * Code, escaped characters, and explicit $$ math retain their original source.
 */
export function currencySafeMarkdown(text: string): string {
  return text.replace(
    /(`{3,}|~{3,})[^\n]*\n[\s\S]*?\1|(`+)[^`]*?\2|\\\((?:[^\\\n]|\\[^)\n])*\\\)|\\\[(?:[^\\]|\\[^\]])*\\\]|\\[\s\S]|\$\$[\s\S]*?\$\$|\$(?=\d[\d,]*(?:\.\d+)?(?:[ \t]+[a-zA-Z]{2,}\b|[*_~]{1,2}(?=[\s.,;:!?)\]]|$)|[.,;:!?](?:\s|$)|$))/g,
    (match) => {
      if (match === '$') return '\\$';
      if (match.length > 4 && match.startsWith('\\(')) {
        return `$${match.slice(2, -2)}$`;
      }
      if (match.length > 4 && match.startsWith('\\[')) {
        // remark-math requires display delimiters on their own lines.
        return `\n$$\n${match.slice(2, -2).trim()}\n$$\n`;
      }
      return match;
    },
  );
}
