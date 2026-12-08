const EMOJI_SEQUENCE_REGEX =
  /(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|(?:(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\p{Emoji_Modifier})?(?:\u200D(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F?)(?:\p{Emoji_Modifier})?)*))/gu;

export function findEmojis(text: string): string[] {
  const matches = text.match(EMOJI_SEQUENCE_REGEX);
  return matches ? Array.from(matches) : [];
}

export function assertNoEmojis(text: string, context = 'rendered content'): void {
  const emojis = findEmojis(text);
  if (emojis.length > 0) {
    throw new Error(
      `Found forbidden emoji(s) in ${context}: ${emojis.join(', ')}`
    );
  }
}

export function collectElementTextAndLabels(root: ParentNode): string {
  const parts: string[] = [];
  if ('textContent' in root && root.textContent) {
    parts.push(root.textContent);
  }
  const elements = root.querySelectorAll('[aria-label], [title], [placeholder]');
  elements.forEach((el) => {
    for (const attr of ['aria-label', 'title', 'placeholder']) {
      const val = el.getAttribute(attr);
      if (val) parts.push(val);
    }
  });
  return parts.join(' ');
}

export function assertDomHasNoEmojis(root: ParentNode, context = 'DOM'): void {
  assertNoEmojis(collectElementTextAndLabels(root), context);
}
