// The coaching prompt asks the agent to end a reply with 4D metadata tags.
// They are study data for the gateway, not part of the reply the user reads.
// Only a block of tags at the very end of the reply counts: a reply can talk
// about the tags themselves, and that text must still be shown.

const TAGS = ['four_d_dimension', 'teaching_depth'] as const;
type Tag = (typeof TAGS)[number];

// A tag value is a single short word such as "discernment" or "introduce".
const VALUE = /^[A-Za-z_\s-]{0,40}/;
const ELEMENT =
  /(four_d_dimension|teaching_depth)>([A-Za-z_\s-]{0,40})<\/\1>/iy;
// Longer than any metadata block the prompt asks for.
const MAX_TAIL = 400;

const DIMENSIONS = new Set([
  'delegation',
  'description',
  'discernment',
  'diligence',
]);
const DEPTHS = new Set(['introduce', 'reinforce', 'deepen', 'not_applicable']);

export type FourDDimension =
  | 'delegation'
  | 'description'
  | 'discernment'
  | 'diligence';

export type TeachingDepth =
  | 'introduce'
  | 'reinforce'
  | 'deepen'
  | 'not_applicable';

export interface ReplyMetadata {
  four_d_dimension?: FourDDimension;
  teaching_depth?: TeachingDepth;
}

/** Whether `fragment` can still grow into one `<tag>value</tag>` element. */
function isElementPrefix(fragment: string): boolean {
  const lower = fragment.toLowerCase();
  return TAGS.some((tag) => {
    const open = `<${tag}>`;
    if (lower.length <= open.length) return open.startsWith(lower);
    if (!lower.startsWith(open)) return false;
    const rest = lower.slice(open.length);
    const after = rest.slice(VALUE.exec(rest)?.[0].length ?? 0);
    const close = `</${tag}>`;
    return after.length < close.length && close.startsWith(after);
  });
}

/**
 * Parse `tail` as whitespace-separated metadata elements, the last of which
 * may still be arriving. Returns the values found, or null when the text is
 * not (the start of) a metadata block.
 */
function parseTail(tail: string): Partial<Record<Tag, string>> | null {
  const values: Partial<Record<Tag, string>> = {};
  let at = 0;
  for (;;) {
    while (at < tail.length && /\s/.test(tail[at])) at += 1;
    if (at === tail.length) return values;
    if (tail[at] !== '<') return null;
    ELEMENT.lastIndex = at + 1;
    const match = ELEMENT.exec(tail);
    if (!match) return isElementPrefix(tail.slice(at)) ? values : null;
    values[match[1].toLowerCase() as Tag] = match[2].trim().toLowerCase();
    at = ELEMENT.lastIndex;
  }
}

/** Where the trailing metadata block starts, or -1 when there is none. */
function tailStart(raw: string): number {
  let start = -1;
  let at = raw.lastIndexOf('<');
  const floor = Math.max(0, raw.length - MAX_TAIL);
  while (at >= floor) {
    if (parseTail(raw.slice(at))) start = at;
    at = at > 0 ? raw.lastIndexOf('<', at - 1) : -1;
  }
  return start;
}

/**
 * The part of a streaming reply that is safe to show: everything before a
 * trailing block that is, or may still become, 4D metadata. Text that stops
 * looking like metadata is released, so this only grows and can be streamed.
 */
export function visibleReplyText(raw: string): string {
  const start = tailStart(raw);
  return start >= 0 ? raw.slice(0, start) : raw;
}

/** Split a finished reply into the text to show and its 4D metadata. */
export function splitReplyMetadata(raw: string): {
  text: string;
  metadata: ReplyMetadata;
} {
  const start = tailStart(raw);
  if (start < 0) return { text: raw.trimEnd(), metadata: {} };
  const values = parseTail(raw.slice(start)) ?? {};
  const dimension = values.four_d_dimension;
  const depth = values.teaching_depth;
  return {
    text: raw.slice(0, start).trimEnd(),
    metadata: {
      ...(dimension && DIMENSIONS.has(dimension)
        ? { four_d_dimension: dimension as FourDDimension }
        : {}),
      ...(depth && DEPTHS.has(depth)
        ? { teaching_depth: depth as TeachingDepth }
        : {}),
    },
  };
}
