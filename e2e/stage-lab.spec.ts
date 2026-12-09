import { expect, test } from '@playwright/test';

const EMOJI_REGEX =
  /(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|(?:(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\p{Emoji_Modifier})?(?:\u200D(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F?)(?:\p{Emoji_Modifier})?)*))/gu;

async function expectZeroEmojis(page: import('@playwright/test').Page) {
  const combinedText = await page.evaluate(() => {
    const parts: string[] = [];
    if (document.body.innerText) parts.push(document.body.innerText);
    document
      .querySelectorAll('[aria-label], [title], [placeholder]')
      .forEach((el) => {
        for (const attr of ['aria-label', 'title', 'placeholder']) {
          const v = el.getAttribute(attr);
          if (v) parts.push(v);
        }
      });
    return parts.join(' ');
  });
  const found = combinedText.match(EMOJI_REGEX) ?? [];
  expect(found).toEqual([]);
}

const STATIONS = [
  {
    id: 'zombie-vote',
    route: '/stations/zombie-vote',
    titleTh: 'ซอมบี้โหวต',
    subtitleEn: 'ZOMBIE VOTE',
    startLabel: 'เริ่มเล่น',
  },
  {
    id: 'superpower',
    route: '/stations/superpower',
    titleTh: 'พลังพิเศษ',
    subtitleEn: 'SUPERPOWER',
    startLabel: 'เริ่มเล่น',
  },
  {
    id: 'voice',
    route: '/stations/voice',
    titleTh: 'คลื่นเสียง',
    subtitleEn: 'VOICE',
    startLabel: 'เริ่มเล่น',
  },
  {
    id: 'rebel-shadow',
    route: '/stations/rebel-shadow',
    titleTh: 'เงาสวนทาง',
    subtitleEn: 'REBEL SHADOW',
    startLabel: 'เริ่มเล่น',
  },
  {
    id: 'avatar',
    route: '/stations/avatar',
    titleTh: 'ร่างเสมือน',
    subtitleEn: 'AVATAR',
    startLabel: 'เริ่มเล่น',
  },
] as const;

test.describe('Puppydoo Puppa App Shell & Hub smoke tests', () => {
  test('Hub displays Dark Studio 5-card grid with Google Sans typography, zero paragraphs, and navigates to all 5 Stations', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Puppydoo Puppa' })
    ).toBeVisible();
    await expect(page.locator('p')).toHaveCount(0);
    await expect(page.locator('a[href="/ipad-check"]')).toHaveCount(0);
    await expectZeroEmojis(page);

    const fontFamily = await page.evaluate(
      () => getComputedStyle(document.body).fontFamily
    );
    expect(fontFamily.toLowerCase()).toMatch(/google sans|noto sans thai/);

    for (const station of STATIONS) {
      const card = page.locator(`[data-station-card="${station.id}"]`);
      await expect(card).toBeVisible();
      await expect(card).toContainText(station.titleTh);
      await expect(card).toContainText(station.subtitleEn);

      await card.click();
      await expect(page).toHaveURL(new RegExp(`${station.route}$`), {
        timeout: 15_000,
      });

      const startBtn = page.getByRole('button', { name: station.startLabel });
      await expect(startBtn).toBeVisible();
      const shell = page.locator(`[data-station-shell="${station.id}"]`);
      await expect(shell).toHaveAttribute('data-lifecycle-phase', 'idle');

      // Each station presents its stage before asking for camera or microphone access.
      const coverage = await page.evaluate(() => {
        const canvas = document.querySelector('canvas');
        if (!canvas) return 0;
        const rect = canvas.getBoundingClientRect();
        return (rect.width * rect.height) / (window.innerWidth * window.innerHeight);
      });
      expect(coverage).toBeGreaterThanOrEqual(0.9);
      await expectZeroEmojis(page);

      await page.getByRole('link', { name: 'กลับหน้าหลัก' }).click();
      await expect(page).toHaveURL(/\/$/);
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Station shell supports Display Mode switching, Station Settings in both modes, Quick Guide วิธีเล่น capsule, and visibility recovery', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/stations/superpower');

    // Entry Quick Guide is visible on idle with visual SVG tiles
    await expect(
      page.getByRole('dialog', { name: /วิธีเล่น/ })
    ).toBeVisible();
    await expectZeroEmojis(page);

    // Station Settings can be inspected in Camera Mode before opening a physical camera
    const shell = page.locator('[data-station-shell="superpower"]');
    await expect(shell).toHaveAttribute('data-lifecycle-phase', 'idle');

    await page.getByRole('button', { name: 'ตั้งค่าสเตชัน' }).click();
    const settingsDialog = page.getByRole('dialog', {
      name: 'ตั้งค่าสเตชัน',
    });
    await expect(settingsDialog).toBeVisible();
    await expect(
      settingsDialog.getByRole('group', { name: 'จำนวนมือที่ตรวจจับ' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'ปิดตั้งค่าสเตชัน' }).click();
    await expect(settingsDialog).toHaveCount(0);

    // Switch to Projector Mode -> pure #000000 backdrop
    await page.getByRole('button', { name: 'Projector Mode' }).click();
    await expect(shell).toHaveAttribute('data-display-mode', 'projector');
    const bgColor = await shell.evaluate(
      (el) => getComputedStyle(el).backgroundColor
    );
    expect(bgColor).toBe('rgb(0, 0, 0)');
    await expect(page.getByRole('button', { name: 'Projector Mode' })).toBeVisible();

    // Open Station Settings with keyboard 'h'
    await page.keyboard.press('h');
    await expect(settingsDialog).toBeVisible();
    await expect(
      page.getByRole('switch', { name: 'Actor Blackout Mask' })
    ).toBeVisible();
    await expect(
      page.getByRole('slider', { name: 'Blackout Padding' })
    ).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Mirror' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Fullscreen/i })
    ).toBeVisible();
    await expectZeroEmojis(page);

    // Close via 'H', reopen via bottom-bar settings button, return to Camera Mode
    await page.keyboard.press('H');
    await expect(settingsDialog).toHaveCount(0);

    await page.getByRole('button', { name: 'ตั้งค่าสเตชัน' }).click();
    await expect(settingsDialog).toBeVisible();
    await settingsDialog.getByRole('button', { name: 'Camera Mode' }).click();
    await expect(shell).toHaveAttribute('data-display-mode', 'ipad');

    // Exercise pause and resume using Voice (fake mic stream, no MediaPipe/WebGL init needed).
    await page.goto('/stations/voice');
    await page.getByRole('button', { name: 'เริ่มเล่น' }).click();
    const voiceShell = page.locator('[data-station-shell="voice"]');
    await expect(voiceShell).toHaveAttribute('data-lifecycle-phase', 'active', { timeout: 15_000 });
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await expect(voiceShell).toHaveAttribute('data-lifecycle-phase', 'paused');
    const resumeBtn = page.getByRole('button', { name: 'เริ่มต่อ' });
    await expect(resumeBtn).toBeVisible();
    await resumeBtn.click();
    await expect(voiceShell).toHaveAttribute('data-lifecycle-phase', 'active', { timeout: 15_000 });

    expect(consoleErrors).toEqual([]);
  });
});
