export type StationId =
  | 'zombie-vote'
  | 'superpower'
  | 'voice'
  | 'rebel-shadow'
  | 'avatar';

export type StationStartKind = 'play' | 'camera' | 'microphone';

export interface StationDefinition {
  readonly id: StationId;
  readonly route: `/stations/${StationId}`;
  readonly titleTh: string;
  readonly subtitleEn: string;
  readonly startActionLabel: string;
  readonly startKind: StationStartKind;
  readonly supportsCamera: boolean;
  readonly supportsBlackout: boolean;
  readonly defaultBlackoutEnabled: boolean;
  readonly accentHex: string;
  readonly playHintsTh: readonly string[];
  readonly stageIdeaTh: string;
}

export const STATIONS: readonly StationDefinition[] = [
  {
    id: 'zombie-vote',
    route: '/stations/zombie-vote',
    titleTh: 'ซอมบี้โหวต',
    subtitleEn: 'ZOMBIE VOTE',
    startActionLabel: 'เริ่มเล่น',
    startKind: 'play',
    supportsCamera: false,
    supportsBlackout: false,
    defaultBlackoutEnabled: false,
    accentHex: '#ef4444',
    playHintsTh: [
      'สแกน QR จากมือถือผู้ชมเพื่อร่วมโหวตเส้นทางเรื่องและสกิลในแต่ละองก์',
      'ใช้แถบจำลองโหวตด้านล่างได้ทันทีเมื่อทดลองเล่นคนเดียวหรือไม่มีอินเทอร์เน็ต',
    ],
    stageIdeaTh:
      'ต่อยอดเป็นละครเวทีโต้ตอบที่ผู้ชมทั้งโรงร่วมกำหนดชะตากรรมนักแสดงสดบนฉากหลังโปรเจกเตอร์',
  },
  {
    id: 'superpower',
    route: '/stations/superpower',
    titleTh: 'พลังพิเศษ',
    subtitleEn: 'SUPERPOWER',
    startActionLabel: 'เปิดกล้อง',
    startKind: 'camera',
    supportsCamera: true,
    supportsBlackout: true,
    defaultBlackoutEnabled: true,
    accentHex: '#38bdf8',
    playHintsTh: [
      'แบมือสร้างลูกพลัง ชี้นิ้ววาดแสง กำมือชาร์จแล้วแบปล่อยคลื่นกระแทก หรือยกสองมือปล่อยสายฟ้า',
      'สลับไป Projector Mode เพื่อฉายเฉพาะเอฟเฟกต์แสงบนฉากดำรอบตัวนักแสดง',
    ],
    stageIdeaTh:
      'ให้นักแสดงควบคุมแสงและวิชวลเวทีด้วยท่าทางมือสด ๆ แทนการกดคิวล่วงหน้า',
  },
  {
    id: 'voice',
    route: '/stations/voice',
    titleTh: 'คลื่นเสียง',
    subtitleEn: 'VOICE',
    startActionLabel: 'เปิดไมค์',
    startKind: 'microphone',
    supportsCamera: false,
    supportsBlackout: true,
    defaultBlackoutEnabled: false,
    accentHex: '#a855f7',
    playHintsTh: [
      'กระซิบสร้างละอองแสง ร้องเสียงต่ำ-สูงเปลี่ยนคลื่นสี ตะโกนปล่อยคลื่นกระแทก ปรบมือสร้างประกายไฟ',
      'กดปุ่มปรับเทียบเสียงห้องเมื่อซ้อมในห้องที่มีเสียงแอร์หรือเสียงรบกวน',
    ],
    stageIdeaTh:
      'เปลี่ยนบทพูด เสียงร้อง และจังหวะปรบมือให้เป็นฉากแสงที่มีชีวิตตอบสนองตามอารมณ์นักแสดง',
  },
  {
    id: 'rebel-shadow',
    route: '/stations/rebel-shadow',
    titleTh: 'เงาสวนทาง',
    subtitleEn: 'REBEL SHADOW',
    startActionLabel: 'เปิดกล้อง',
    startKind: 'camera',
    supportsCamera: true,
    supportsBlackout: true,
    defaultBlackoutEnabled: true,
    accentHex: '#f59e0b',
    playHintsTh: [
      'เลือกรูปลักษณ์เงาดำหรือภาพตัดร่างจริง แล้วสลับพฤติกรรมสวนทาง ดีเลย์ หรือหยุดนิ่งลอยออก',
      'ใน Projector Mode ระบบจะคลุมตัวนักแสดงจริงด้วยสีดำเพื่อให้เงาที่ฉายแยกออกจากร่างชัดเจน',
    ],
    stageIdeaTh:
      'สร้างฉากดวลกับจิตใต้สำนึกหรือร่างคู่ขนานที่เคลื่อนไหวขัดขืนตัวนักแสดงจริงบนเวที',
  },
  {
    id: 'avatar',
    route: '/stations/avatar',
    titleTh: 'ร่างเสมือน',
    subtitleEn: 'AVATAR',
    startActionLabel: 'เปิดกล้อง',
    startKind: 'camera',
    supportsCamera: true,
    supportsBlackout: true,
    defaultBlackoutEnabled: true,
    accentHex: '#10b981',
    playHintsTh: [
      'ขยับแขน ขา และลำตัวหน้ากล้องเพื่อให้หุ่น 2 มิติเคลื่อนไหวตามแบบเรียลไทม์ พร้อมสลับสไตล์ได้ 3 แบบ',
      'ใน Projector Mode กด H หรือแตะมุมจอเพื่อเลื่อนตำแหน่งและปรับขนาดให้ตัวละครยืนคู่กับนักแสดง',
    ],
    stageIdeaTh:
      'ให้ตัวละครเสมือนร่วมแสดงเคียงข้างนักแสดงจริง หรือเชิดตัวละครเหนือจริงสดบนฉากหลังเวที',
  },
] as const;

export function getStationById(id: StationId): StationDefinition {
  const found = STATIONS.find((station) => station.id === id);
  if (!found) {
    throw new Error(`Unknown station id: ${id}`);
  }
  return found;
}
