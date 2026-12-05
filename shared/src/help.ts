/** IDs used by both the manual renderer and search results. */
export function helpHeadingId(title: string): string {
  return title.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');
}
