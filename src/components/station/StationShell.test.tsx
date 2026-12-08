import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { assertDomHasNoEmojis } from '@/lib/emoji';
import { StationCoordinator } from '@/lib/lifecycle/station-lifecycle';
import { getStationById } from '@/lib/stations';
import { StationShell } from './StationShell';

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

describe('StationShell — App Shell & Lifecycle Seam', () => {
  it('hides controls after five seconds and reveals them when the stage is touched', async () => {
    const { container } = render(<StationShell station={getStationById('superpower')} onStart={() => {}}><div data-testid="touch-stage" /></StationShell>);
    fireEvent.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));
    await waitFor(() => expect(container.querySelector('[data-station-shell]')).toHaveAttribute('data-lifecycle-phase', 'active'));
    vi.useFakeTimers();
    fireEvent.pointerDown(screen.getByTestId('touch-stage'));
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.queryByRole('link', { name: 'กลับหน้าหลัก' })).not.toBeInTheDocument();
    fireEvent.pointerDown(screen.getByTestId('touch-stage'));
    expect(screen.getByRole('link', { name: 'กลับหน้าหลัก' })).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Projector Mode' }));
    fireEvent.click(screen.getByRole('button', { name: 'Projector Mode' }));
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.queryByRole('link', { name: 'กลับหน้าหลัก' })).not.toBeInTheDocument();
    fireEvent.pointerDown(screen.getByTestId('touch-stage'));
    expect(screen.getByRole('link', { name: 'กลับหน้าหลัก' })).toBeInTheDocument();
    vi.useRealTimers();
  });
  it('starts only on 1-tap user gesture and tears down all registered resources on unmount', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const trackStop = vi.fn();
    const taskClose = vi.fn();
    const audioClose = vi.fn();
    const onStart = vi.fn((session) => {
      session.registerMediaStream({ getTracks: () => [{ stop: trackStop }] });
      session.registerCloseable({ close: taskClose });
      session.registerAudioContext({ state: 'running', close: audioClose });
    });

    const station = getStationById('superpower');
    const { container, unmount } = render(
      <StationShell
        station={station}
        coordinator={coordinator}
        onStart={onStart}
      >
        {({ phase }) => <div data-testid="stage-phase">{phase}</div>}
      </StationShell>
    );

    // Must not start hardware automatically before user gesture
    expect(onStart).not.toHaveBeenCalled();
    expect(screen.getByTestId('stage-phase')).toHaveTextContent('idle');
    expect(screen.getByRole('link', { name: /กลับหน้าหลัก/i })).toHaveAttribute(
      'href',
      '/'
    );

    const startButton = screen.getByRole('button', { name: 'เริ่มเล่น' });
    await user.click(startButton);

    await waitFor(() => {
      expect(screen.getByTestId('stage-phase')).toHaveTextContent('active');
    });
    expect(onStart).toHaveBeenCalledTimes(1);
    assertDomHasNoEmojis(container, 'StationShell active');

    unmount();

    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(taskClose).toHaveBeenCalledTimes(1);
    expect(audioClose).toHaveBeenCalledTimes(1);
    expect(coordinator.getActiveStationId()).toBeNull();
  });

  it('shows a concise Thai Safari recovery guide on permission denial and allows retry or demo fallback', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const onDemo = vi.fn();
    let shouldFail = true;
    const onStart = vi.fn(async () => {
      if (shouldFail) {
        const err = new Error('Permission denied');
        err.name = 'NotAllowedError';
        throw err;
      }
    });

    const { container } = render(
      <StationShell
        station={getStationById('voice')}
        coordinator={coordinator}
        onStart={onStart}
        demoFallbackAction={{ label: 'ลองโหมดตัวอย่าง', onSelect: onDemo }}
      >
        {({ phase }) => <div data-testid="stage-phase">{phase}</div>}
      </StationShell>
    );

    await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));

    await waitFor(() => {
      expect(screen.getByTestId('stage-phase')).toHaveTextContent('error');
    });

    expect(screen.getByRole('alert')).toHaveTextContent(/Safari/i);
    expect(screen.getByRole('alert')).toHaveTextContent(/ไมโครโฟน/);
    assertDomHasNoEmojis(container, 'StationShell permission error');

    await user.click(screen.getByRole('button', { name: 'ลองโหมดตัวอย่าง' }));
    expect(onDemo).toHaveBeenCalledTimes(1);

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));

    await waitFor(() => {
      expect(screen.getByTestId('stage-phase')).toHaveTextContent('active');
    });
  });

  it('switches Display Mode to Projector Mode with pure #000000 backdrop, hides controls, and toggles calibration panel via H key or corner tap', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const requestFullscreen = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    });

    const { container } = render(
      <StationShell
        station={getStationById('avatar')}
        coordinator={coordinator}
        projectorCalibrationExtras={
          <div data-testid="avatar-calibration-extra">X-Offset</div>
        }
      >
        {({ displayMode, calibration }) => (
          <div data-testid="stage-state">
            {`${displayMode}|mask:${calibration.blackoutMaskEnabled}|pad:${calibration.blackoutPaddingPx}|mirror:${calibration.mirror}`}
          </div>
        )}
      </StationShell>
    );

    const shellRoot = container.querySelector('[data-station-shell="avatar"]')!;
    expect(shellRoot).toHaveAttribute('data-display-mode', 'ipad');
    expect(screen.getByTestId('stage-state')).toHaveTextContent(
      'ipad|mask:true|pad:12|mirror:true'
    );

    // Switch into Projector Mode
    await user.click(screen.getByRole('button', { name: /Projector Mode/i }));

    expect(shellRoot).toHaveAttribute('data-display-mode', 'projector');
    expect(shellRoot).toHaveStyle({ backgroundColor: '#000000' });
    // Controls remain available until the idle timeout.
    expect(
      screen.queryByRole('button', { name: /Projector Mode/i })
    ).toBeInTheDocument();
    expect(screen.getByTestId('stage-state')).toHaveTextContent(
      'projector|mask:true|pad:12|mirror:false'
    );
    // Calibration drawer starts closed
    expect(
      screen.queryByRole('dialog', { name: /Projector Calibration/i })
    ).not.toBeInTheDocument();

    // Press keyboard 'H' to reveal calibration panel
    await user.keyboard('h');
    const dialog = screen.getByRole('dialog', {
      name: /Projector Calibration/i,
    });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByTestId('avatar-calibration-extra')).toBeInTheDocument();
    assertDomHasNoEmojis(container, 'Projector calibration drawer');

    // Toggle Actor Blackout Mask off, adjust padding to 28 px, toggle Mirror on, tap Fullscreen
    const blackoutSwitch = screen.getByRole('switch', {
      name: /Actor Blackout Mask/i,
    });
    await user.click(blackoutSwitch);
    expect(blackoutSwitch).toHaveAttribute('aria-checked', 'false');

    const paddingSlider = screen.getByRole('slider', {
      name: /Padding/i,
    });
    expect(paddingSlider).toHaveAttribute('min', '0');
    expect(paddingSlider).toHaveAttribute('max', '40');
    fireEvent.change(paddingSlider, { target: { value: '28' } });

    const mirrorSwitch = screen.getByRole('switch', { name: /Mirror/i });
    await user.click(mirrorSwitch);
    expect(mirrorSwitch).toHaveAttribute('aria-checked', 'true');

    await user.click(screen.getByRole('button', { name: /Fullscreen/i }));
    expect(requestFullscreen).toHaveBeenCalledTimes(1);

    expect(screen.getByTestId('stage-state')).toHaveTextContent(
      'projector|mask:false|pad:28|mirror:true'
    );

    // Press 'H' again to hide calibration panel, then re-open via discreet corner tap
    await user.keyboard('H');
    expect(
      screen.queryByRole('dialog', { name: /Projector Calibration/i })
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /เปิดแผงปรับเทียบโปรเจกเตอร์/i })
    );
    expect(
      screen.getByRole('dialog', { name: /Projector Calibration/i })
    ).toBeInTheDocument();

    // Switch back to iPad Mode from calibration drawer
    await user.click(within(screen.getByRole('dialog', { name: /Projector Calibration/i })).getByRole('button', { name: /Camera Mode/i }));
    expect(shellRoot).toHaveAttribute('data-display-mode', 'ipad');
    expect(screen.getByTestId('stage-state')).toHaveTextContent(
      'ipad|mask:false|pad:28|mirror:true'
    );
  });

  it('pauses cleanly on visibilitychange or webglcontextlost and recovers with a 1-tap เริ่มต่อ button', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const closeTask = vi.fn();
    let runCount = 0;

    const onStart = vi.fn((session) => {
      runCount += 1;
      session.registerCloseable({ close: closeTask });
    });

    const { container } = render(
      <StationShell
        station={getStationById('rebel-shadow')}
        coordinator={coordinator}
        onStart={onStart}
      >
        {({ phase, bindWebGLCanvas }) => (
          <>
            <div data-testid="stage-phase">{phase}</div>
            <canvas ref={bindWebGLCanvas} data-testid="stage-canvas" />
          </>
        )}
      </StationShell>
    );

    await user.click(screen.getByRole('button', { name: 'เริ่มเล่น' }));
    await waitFor(() => {
      expect(screen.getByTestId('stage-phase')).toHaveTextContent('active');
    });

    // Simulate iPad tab hide & return
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    fireEvent(document, new Event('visibilitychange'));

    expect(screen.getByTestId('stage-phase')).toHaveTextContent('paused');
    expect(closeTask).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    fireEvent(document, new Event('visibilitychange'));

    const resumeButton = screen.getByRole('button', { name: 'เริ่มต่อ' });
    expect(resumeButton).toBeInTheDocument();
    assertDomHasNoEmojis(container, 'StationShell paused visibility');

    await user.click(resumeButton);
    await waitFor(() => {
      expect(screen.getByTestId('stage-phase')).toHaveTextContent('active');
    });
    expect(runCount).toBe(2);

    // Simulate WebGL context loss on bound canvas
    const canvas = screen.getByTestId('stage-canvas');
    const contextLostEvent = new Event('webglcontextlost', {
      cancelable: true,
    });
    fireEvent(canvas, contextLostEvent);

    expect(contextLostEvent.defaultPrevented).toBe(true);
    expect(screen.getByTestId('stage-phase')).toHaveTextContent('paused');
    expect(closeTask).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'เริ่มต่อ' }));
    await waitFor(() => {
      expect(screen.getByTestId('stage-phase')).toHaveTextContent('active');
    });
    expect(runCount).toBe(3);
  });

  it('keeps the (i) info drawer closed by default and toggles concise play hints and stage ideas on tap', async () => {
    const user = userEvent.setup();
    const coordinator = new StationCoordinator();
    const station = getStationById('zombie-vote');

    const { container } = render(
      <StationShell station={station} coordinator={coordinator}>
        <div />
      </StationShell>
    );

    // Closed by default — primary stage must stay uncluttered
    expect(
      screen.queryByRole('dialog', { name: /ข้อมูลสเตชัน/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(station.stageIdeaTh)).not.toBeInTheDocument();

    const infoButton = screen.getByRole('button', { name: /ข้อมูลสเตชัน/i });
    expect(infoButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(infoButton);

    expect(infoButton).toHaveAttribute('aria-expanded', 'true');
    const drawer = screen.getByRole('dialog', { name: /ข้อมูลสเตชัน/i });
    expect(drawer).toHaveTextContent(station.playHintsTh[0]);
    expect(drawer).toHaveTextContent(station.stageIdeaTh);
    assertDomHasNoEmojis(container, 'StationShell info drawer open');

    await user.click(screen.getByRole('button', { name: /ปิดข้อมูลสเตชัน/i }));
    expect(
      screen.queryByRole('dialog', { name: /ข้อมูลสเตชัน/i })
    ).not.toBeInTheDocument();
  });

  it('keeps info drawer, Projector Calibration panel, and error overlay visible past 5s and keeps (i) clickable in Projector Mode', async () => {
    vi.useFakeTimers();
    try {
      const coordinator = new StationCoordinator();
      const station = getStationById('superpower');
      render(
        <StationShell station={station} coordinator={coordinator}>
          <div />
        </StationShell>
      );

      // Start station into active phase
      fireEvent.click(screen.getByRole('button', { name: station.startActionLabel }));
      await act(async () => {
        await Promise.resolve();
      });

      // Open (i) info drawer -> must NOT auto-hide after 5s
      fireEvent.click(screen.getByRole('button', { name: /ข้อมูลสเตชัน/i }));
      expect(screen.getByRole('dialog', { name: /ข้อมูลสเตชัน/i })).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(6_000);
      });
      expect(screen.getByRole('dialog', { name: /ข้อมูลสเตชัน/i })).toBeInTheDocument();

      // Close (i), switch to Projector Mode, confirm (i) is still directly clickable (not blocked by corner hotspot)
      fireEvent.click(screen.getByRole('button', { name: /ปิดข้อมูลสเตชัน/i }));
      fireEvent.click(screen.getByRole('button', { name: /Projector Mode/i }));
      fireEvent.click(screen.getByRole('button', { name: /ข้อมูลสเตชัน/i }));
      expect(screen.getByRole('dialog', { name: /ข้อมูลสเตชัน/i })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /ปิดข้อมูลสเตชัน/i }));

      // Open Projector Calibration -> must NOT auto-hide after 5s
      fireEvent.click(screen.getByRole('button', { name: /เปิดแผงปรับเทียบโปรเจกเตอร์/i }));
      expect(screen.getByRole('dialog', { name: /Projector Calibration/i })).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(6_000);
      });
      expect(screen.getByRole('dialog', { name: /Projector Calibration/i })).toBeInTheDocument();

      // Close calibration -> controls auto-hide after 5s and corner hotspot appears
      fireEvent.click(screen.getByRole('button', { name: /ปิดแผงปรับเทียบโปรเจกเตอร์/i }));
      act(() => {
        vi.advanceTimersByTime(5_100);
      });
      expect(screen.queryByRole('button', { name: /ข้อมูลสเตชัน/i })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /เปิดแผงปรับเทียบโปรเจกเตอร์/i })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
