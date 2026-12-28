import type { Place } from './api';

/** The API's own key: case and Latin accents folded, separators dropped, Thai vowel and tone marks kept. */
export function searchKey(text: string): string {
  return text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9\u0e00-\u0e7f]/g, '');
}

/** The server returns at most this many places; a shorter answer is every place that matched. */
export const SEARCH_LIMIT = 10;

/**
 * Answers already fetched in this tab, so a query typed again (backspace, retyping, reopening the search)
 * shows at once without a request. Bounded; the oldest answer goes first.
 */
export class PlaceAnswers {
  private readonly answers = new Map<string, Place[]>();

  constructor(private readonly size = 200) {}

  /** The answer without counting it as used (safe during render). */
  peek(query: string): Place[] | undefined {
    return this.answers.get(searchKey(query));
  }

  get(query: string): Place[] | undefined {
    const key = searchKey(query);
    const found = this.answers.get(key);
    if (found) {
      this.answers.delete(key);
      this.answers.set(key, found);
    }
    return found;
  }

  set(query: string, places: Place[]) {
    const key = searchKey(query);
    this.answers.delete(key);
    this.answers.set(key, places);
    while (this.answers.size > this.size) this.answers.delete(this.answers.keys().next().value as string);
  }
}

/**
 * What to show while the server answers a longer query: the places already on screen whose name still
 * contains it, in their order. Every server match of the new query is also a match of a shorter one it
 * contains, so this only ever drops places that cannot match. It can miss a place found by an alternate
 * name; the server's answer replaces it moments later.
 */
export function narrow(shown: { query: string; places: Place[] } | null, query: string): Place[] {
  if (!shown) return [];
  const before = searchKey(shown.query);
  const now = searchKey(query);
  if (before.length < 2 || !now.includes(before)) return [];
  return shown.places.filter((p) => [p.name_th, p.name_en].some((name) => name && searchKey(name).includes(now)));
}
