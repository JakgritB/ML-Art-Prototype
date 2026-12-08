import { describe, expect, it } from 'vitest';
import { assertNoEmojis, findEmojis } from './emoji';

describe('zero-emoji guard', () => {
  it('detects common pictographic emojis and symbol emojis in strings', () => {
    expect(findEmojis('ซอมบี้โหวต 🧟‍♂️ เริ่มเลย 🔥')).toEqual(['🧟‍♂️', '🔥']);
    expect(findEmojis('Stage Lab ✨')).toEqual(['✨']);
    expect(findEmojis('กดเพื่อเริ่ม 🎬')).toEqual(['🎬']);
  });

  it('allows Thai text, English text, digits, punctuation, and typographic arrows without false positives', () => {
    const cleanText =
      'Stage Lab · ซอมบี้โหวต (ZOMBIE VOTE) — iPad Mode ↔ Projector Mode · 0–40 px · 100% #000000';
    expect(findEmojis(cleanText)).toEqual([]);
    expect(() => assertNoEmojis(cleanText)).not.toThrow();
  });

  it('throws a descriptive error when assertNoEmojis encounters an emoji', () => {
    expect(() => assertNoEmojis('พลังพิเศษ ⚡')).toThrow(/emoji/i);
  });
});
