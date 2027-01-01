/** Keep currency amounts from opening inline LaTeX spans.
 * Closing emphasis markers can immediately follow an amount, e.g. **$50**.
 * Code, escaped characters, and explicit $$ math retain their original source.
 */
export function currencySafeMarkdown(text: string): string {
  return text.replace(
    /(`{3,}|~{3,})[^\n]*\n[\s\S]*?\1|(`+)[^`]*?\2|\\[\s\S]|\$\$[\s\S]*?\$\$|\$(?=\d[\d,]*(?:\.\d+)?(?:[ \t]+[a-zA-Z]{2,}\b|[*_~]{1,2}(?=[\s.,;:!?)\]]|$)|[.,;:!?](?:\s|$)|$))/g,
    (match) => (match === '$' ? '\\$' : match),
  );
}
