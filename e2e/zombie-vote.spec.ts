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

async function advanceHostUntilVisible(
  hostPage: import('@playwright/test').Page,
  target: import('@playwright/test').Locator,
  maxMs: number
) {
  const stepMs = 500;
  // The game clamps each rendered frame to 100ms after a background-tab jump.
  const maxSteps = Math.ceil(maxMs / 100);
  for (let i = 0; i < maxSteps; i += 1) {
    if (await target.isVisible()) return;
    await hostPage.clock.fastForward(stepMs);
  }
  await expect(target).toBeVisible();
}

test.describe('Station 1 (Zombie Vote) Host Screen <-> Mobile Voter E2E', () => {
  test('syncs votes, resolves an undefended game, preserves the Room on replay, and supports Projector Mode', async ({
    context,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    const hostPage = await context.newPage();
    hostPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`host: ${msg.text()}`);
    });
    hostPage.on('pageerror', (err) => pageErrors.push(`host: ${err.message}`));

    await hostPage.goto('/stations/zombie-vote');
    await expectZeroEmojis(hostPage);

    // Start Zombie Vote via 1-tap user gesture, then freeze Host clock for deterministic stepping
    await hostPage.getByRole('button', { name: 'เริ่มเล่น' }).click();
    const shell = hostPage.locator('[data-station-shell="zombie-vote"]');
    await expect(shell).toHaveAttribute('data-lifecycle-phase', 'active', { timeout: 60000 });
    // This test exercises voting and the story; landmark handling has separate deterministic tests.
    await hostPage.locator('video').evaluate(video => (video as HTMLVideoElement).pause());
    await hostPage.clock.install();
    const hostNow = await hostPage.evaluate(() => Date.now());
    await hostPage.clock.pauseAt(hostNow + 1000);

    // Verify persistent QR card renders a crisp generated QR image and exposes /vote/[roomCode]
    const qrCard = hostPage.getByTestId('room-qr-card');
    await expect(qrCard).toBeVisible();
    const roomCode = await qrCard.getAttribute('data-room-code');
    const votePath = await qrCard.getAttribute('data-vote-path');
    expect(roomCode).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(votePath).toBe(`/vote/${roomCode}`);
    await expect(qrCard.locator('img')).toBeVisible();

    // Open Mobile Voter page in a second tab (same BrowserContext -> live BroadcastChannel sync)
    const voterPage = await context.newPage();
    await voterPage.setViewportSize({ width: 390, height: 844 });
    voterPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`voter: ${msg.text()}`);
    });
    voterPage.on('pageerror', (err) => pageErrors.push(`voter: ${err.message}`));

    await voterPage.goto(votePath!);
    await expect(voterPage.getByTestId('voter-screen')).toHaveAttribute(
      'data-room-code',
      roomCode!
    );
    await expect(voterPage.locator('audio')).toHaveCount(0);
    await expect(voterPage.getByText('รอช่วงโหวตถัดไป')).toBeVisible();
    await expectZeroEmojis(voterPage);

    // Advance Host through Act 1 Theater Hall into Decision Window 1
    await advanceHostUntilVisible(
      hostPage,
      voterPage.getByRole('heading', { name: 'เลือกเส้นทางหนี' }),
      14_000
    );
    await expect(hostPage.getByTestId('host-decision-overlay')).toBeVisible();
    await expect(hostPage.getByTestId('room-qr-card')).toBeVisible();
    await expect(hostPage.getByRole('link', { name: 'กลับหน้าหลัก' })).toHaveCount(0);

    // Voter taps ขึ้นดาดฟ้า (1-tap SVG choice card) -> locked confirmation state
    const rooftopBtn = voterPage.getByRole('button', { name: 'ขึ้นดาดฟ้า' });
    await expect(rooftopBtn.locator('svg')).toBeVisible();
    await rooftopBtn.click();
    await expect(voterPage.getByText('ส่งโหวตแล้ว')).toBeVisible();
    await expect(rooftopBtn).toBeDisabled();

    // Host receives live vote + adds a simulated vote via discreet demo bar
    await hostPage.getByTestId('station-stage-canvas').click({ position: { x: 5, y: 200 } });
    await hostPage.getByTestId('sim-vote-rooftop').click();
    await expect(
      hostPage.locator('[data-tally-option="rooftop"]')
    ).toContainText('2');
    await expectZeroEmojis(hostPage);
    await expectZeroEmojis(voterPage);

    // Resolve Decision Window 1 -> Act 2 Rooftop -> Decision Window 2
    await advanceHostUntilVisible(
      hostPage,
      hostPage.getByText('องก์ 2 · ดาดฟ้า').first(),
      8_000
    );
    await advanceHostUntilVisible(
      hostPage,
      voterPage.getByRole('heading', { name: 'ช่วยหรือป่วน' }),
      15_000
    );

    // Voter selects โล่ฟื้นเลือด (heal/shield)
    await voterPage.getByRole('button', { name: 'โล่ฟื้นเลือด' }).click();
    await expect(voterPage.getByText('ส่งโหวตแล้ว')).toBeVisible();

    // With the fake camera paused, the story still reaches a valid ending.
    await advanceHostUntilVisible(
      hostPage,
      hostPage.getByTestId('host-ending-overlay'),
      60_000
    );

    const endingTitle = await hostPage.getByTestId('host-ending-overlay').getByRole('heading').innerText();
    expect(['โดนรุม', 'รอดขึ้นเฮลิคอปเตอร์', 'ฝ่าดงซอมบี้รอด']).toContain(endingTitle);
    await expect(voterPage.getByRole('heading', { name: endingTitle })).toBeVisible();
    await expectZeroEmojis(hostPage);
    await expectZeroEmojis(voterPage);

    // 1-tap เล่นใหม่ replay preserves the exact same Room code & QR and resets Voter without re-scanning
    await hostPage.getByRole('button', { name: 'เล่นใหม่' }).click();
    await expect(hostPage.getByTestId('host-ending-overlay')).toHaveCount(0);
    await expect(hostPage.getByTestId('room-qr-card')).toHaveAttribute(
      'data-room-code',
      roomCode!
    );
    await expect(voterPage.getByText('รอช่วงโหวตถัดไป')).toBeVisible();

    // Verify Projector Mode on Zombie Vote: pure #000000 backdrop, hidden controls, no Actor Blackout Mask
    await hostPage.getByRole('button', { name: 'Projector Mode' }).click();
    await expect(shell).toHaveAttribute('data-display-mode', 'projector');
    const bgColor = await shell.evaluate(
      (el) => getComputedStyle(el).backgroundColor
    );
    expect(bgColor).toBe('rgb(0, 0, 0)');
    await expect(hostPage.getByTestId('room-qr-card')).toBeVisible();

    await hostPage.keyboard.press('h');
    await expect(
      hostPage.getByRole('dialog', { name: 'Projector Calibration' })
    ).toBeVisible();
    await expect(
      hostPage.getByRole('switch', { name: 'Actor Blackout Mask' })
    ).toHaveCount(0);

    await voterPage.close();
    await hostPage.close();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
