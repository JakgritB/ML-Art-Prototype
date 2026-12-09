// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { assertDomHasNoEmojis } from '@/lib/emoji';
import { StageLabHub } from './StageLabHub';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe('StageLabHub', () => {
  it('renders only the Puppydoo Puppa title and five visual Station cards linking to canonical routes with zero paragraphs and zero emojis', () => {
    const getUserMedia = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    const { container } = render(<StageLabHub />);

    expect(
      screen.getByRole('heading', { level: 1, name: /Puppydoo Puppa/i })
    ).toBeInTheDocument();

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(5);

    const expected = [
      { href: '/stations/zombie-vote', th: 'ซอมบี้โหวต', en: 'ZOMBIE VOTE' },
      { href: '/stations/superpower', th: 'พลังพิเศษ', en: 'SUPERPOWER' },
      { href: '/stations/voice', th: 'คลื่นเสียง', en: 'VOICE' },
      { href: '/stations/rebel-shadow', th: 'เงาสวนทาง', en: 'REBEL SHADOW' },
      { href: '/stations/avatar', th: 'ร่างเสมือน', en: 'AVATAR' },
    ];

    expected.forEach((item, index) => {
      expect(links[index]).toHaveAttribute('href', item.href);
      expect(links[index]).toHaveTextContent(item.th);
      expect(links[index]).toHaveTextContent(item.en);
      // Every Station card carries bespoke SVG artwork
      expect(links[index].querySelector('svg')).not.toBeNull();
    });

    // Zero explanatory paragraphs on Hub
    expect(container.querySelectorAll('p')).toHaveLength(0);
    // Diagnostic route must stay unlinked from Hub
    expect(container.querySelector('a[href="/ipad-check"]')).toBeNull();
    // Never requests hardware permissions on Hub
    expect(getUserMedia).not.toHaveBeenCalled();
    // Zero emojis anywhere in Hub DOM
    assertDomHasNoEmojis(container, 'StageLabHub');
  });
});
