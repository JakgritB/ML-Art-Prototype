import { describe, expect, it } from 'vitest';
import { assertNoEmojis } from './emoji';
import { STATIONS, getStationById } from './stations';

describe('canonical Station registry', () => {
  it('defines all five Stage Lab Stations with canonical routes and Thai/English labels', () => {
    expect(STATIONS.map((s) => ({
      id: s.id,
      route: s.route,
      titleTh: s.titleTh,
      subtitleEn: s.subtitleEn,
      startActionLabel: s.startActionLabel,
    }))).toEqual([
      {
        id: 'zombie-vote',
        route: '/stations/zombie-vote',
        titleTh: 'ซอมบี้โหวต',
        subtitleEn: 'ZOMBIE VOTE',
        startActionLabel: 'เริ่มเล่น',
      },
      {
        id: 'superpower',
        route: '/stations/superpower',
        titleTh: 'พลังพิเศษ',
        subtitleEn: 'SUPERPOWER',
        startActionLabel: 'เริ่มเล่น',
      },
      {
        id: 'voice',
        route: '/stations/voice',
        titleTh: 'คลื่นเสียง',
        subtitleEn: 'VOICE',
        startActionLabel: 'เริ่มเล่น',
      },
      {
        id: 'rebel-shadow',
        route: '/stations/rebel-shadow',
        titleTh: 'เงาสวนทาง',
        subtitleEn: 'REBEL SHADOW',
        startActionLabel: 'เริ่มเล่น',
      },
      {
        id: 'avatar',
        route: '/stations/avatar',
        titleTh: 'ร่างเสมือน',
        subtitleEn: 'AVATAR',
        startActionLabel: 'เริ่มเล่น',
      },
    ]);
  });

  it('provides concise info drawer metadata with zero emojis across every Station', () => {
    for (const station of STATIONS) {
      expect(getStationById(station.id)).toBe(station);
      expect(station.playHintsTh.length).toBeGreaterThanOrEqual(1);
      expect(station.stageIdeaTh.length).toBeGreaterThan(5);
      assertNoEmojis(
        [
          station.titleTh,
          station.subtitleEn,
          station.startActionLabel,
          ...station.playHintsTh,
          station.stageIdeaTh,
        ].join(' '),
        `station ${station.id}`
      );
    }
  });
});
