# รายงานวิจัยความเป็นไปได้ทางเทคนิค: Stage Lab 5 โหมดบน iPadOS Safari

**วันที่จัดทำ:** 8 ธันวาคม 2026  
**บริบทโปรเจกต์:** ต้นแบบเว็บแอปพลิเคชัน (Web Prototype) สำหรับให้นักศึกษาสาขาการแสดงทดลองผ่าน **Safari บน iPad** (อ้างอิงบริบทจาก [`stage-lab-handoff.md`](../../stage-lab-handoff.md))  
**ขอบเขตการวิจัย:** ตรวจสอบข้อจำกัดแพลตฟอร์ม WebKit/iPadOS Safari, MediaPipe Tasks Vision, เทคนิคกราฟิก/เสียง/อวาตาร์ และระบบ Real-time Sync จาก **แหล่งข้อมูลปฐมภูมิ (Primary Sources)** สำหรับทั้ง 5 โหมดที่ขยายเพิ่มเติม

> **หมายเหตุสำคัญด้านความน่าเชื่อถือของหลักฐาน:** ข้อมูลข้อจำกัด API, โควตาฟรี และปัญหาเฉพาะของ Safari/MediaPipe ในรายงานนี้อ้างอิงจากเอกสารทางการและ issue tracker ของผู้พัฒนาโดยตรง ส่วนประสิทธิภาพจริง (FPS, ความร้อน, การจัดการ RAM) ขึ้นอยู่กับ **รุ่นฮาร์ดแวร์ iPad และเวอร์ชัน iPadOS ที่ใช้จริง** ซึ่งยังไม่สามารถรับรองได้จนกว่าจะทดสอบบนเครื่องเป้าหมาย (ดูหัวข้อ [8. iPad Early Device-Test Checklist](#8-ipad-early-device-test-checklist))

---

## สารบัญ

1. [บทสรุปผู้บริหารและตารางประเมินความเสี่ยงบน iPad (Executive Summary & Risk Matrix)](#1-บทสรุปผู้บริหารและตารางประเมินความเสี่ยงบน-ipad)
2. [ข้อจำกัดแกนหลักของแพลตฟอร์ม iPadOS Safari (WebKit)](#2-ข้อจำกัดแกนหลักของแพลตฟอร์ม-ipados-safari-webkit)
3. [MediaPipe Tasks Vision (`@mediapipe/tasks-vision`) บนเว็บและ iPad Safari](#3-mediapipe-tasks-vision-mediapipetasks-vision-บนเว็บและ-ipad-safari)
4. [วิเคราะห์เชิงเทคนิค Mode 4: เงาสวนทางกับเจ้าของร่าง (Contrary Shadow — Silhouette + Performer Cutout Copy)](#4-วิเคราะห์เชิงเทคนิค-mode-4-เงาสวนทางกับเจ้าของร่าง-contrary-shadow)
5. [วิเคราะห์เชิงเทคนิค Mode 5: ตัวละครเสมือนสะท้อนการเคลื่อนไหว (Virtual Avatar)](#5-วิเคราะห์เชิงเทคนิค-mode-5-ตัวละครเสมือนสะท้อนการเคลื่อนไหว-virtual-avatar)
6. [วิเคราะห์เชิงเทคนิค Mode 1: เกมซอมบี้สแกน QR โหวตจากมือถือผู้ชม (Real-time Sync & 2D Engine)](#6-วิเคราะห์เชิงเทคนิค-mode-1-เกมซอมบี้สแกน-qr-โหวตจากมือถือผู้ชม)
7. [ข้อควรระวังเชิงปฏิบัติ Mode 2 (พลังพิเศษจากการเคลื่อนไหว) และ Mode 3 (ใช้เสียง)](#7-ข้อควรระวังเชิงปฏิบัติ-mode-2-และ-mode-3)
8. [iPad Early Device-Test Checklist (แผนทดสอบบน iPad จริงตั้งแต่เนิ่น ๆ)](#8-ipad-early-device-test-checklist)

---

## 1. บทสรุปผู้บริหารและตารางประเมินความเสี่ยงบน iPad

### ประเด็นสำคัญและข้อค้นพบที่อาจทำให้ประหลาดใจ (Critical Findings)

1. **ทั้ง 5 โหมด "เป็นไปได้บนเว็บ iPad Safari" แต่ต้องออกแบบสถาปัตยกรรมแบบแยกโหมด (Strict Single-Mode Lifecycle):** ห้ามเปิดหลาย WebGL context หรือโหลดโมเดล MediaPipe ค้างไว้ข้ามโหมด เพราะ WebKit บน iPadOS จำกัดจำนวน active WebGL context (ราว 8–16 context ทั้งระบบ) และมีเพดานหน่วยความจำ `WebContent` ที่เข้มงวด หากไม่สั่ง `.close()` และ `track.stop()` ทุกครั้งที่เปลี่ยนโหมด แท็บ Safari จะรีโหลดหรือแครชทันที
2. **KalidoKit ถูกประกาศ Deprecated อย่างเป็นทางการแล้ว:** หน้า README ของ [`yeemachine/kalidokit`](https://github.com/yeemachine/kalidokit) ระบุชัดเจนว่า *"KalidoKit is now officially deprecated and solutions will be directly integrated into MediaPipe"* และโค้ดเดิมออกแบบสำหรับโครงสร้าง landmark ของ MediaPipe/TFJS รุ่นเก่า ไม่ตรงกับ `@mediapipe/tasks-vision` โดยตรง — สำหรับ Mode 5 แนะนำเริ่มจาก **2D Rigged Puppet** บน Canvas 2D ก่อน และหากต่อยอดเป็น 3D VRM ให้ใช้ `@pixiv/three-vrm` คู่กับตัวแปลง rotation น้ำหนักเบาเอง
3. **`HolisticLandmarker` มีใน `@mediapipe/tasks-vision` แล้ว แต่หนักสำหรับ iPad รุ่นเก่า:** แพ็กเกจรุ่นเก่า `@mediapipe/holistic` ถูกเลิกพัฒนาไปแล้ว และถูกแทนที่ด้วย [`HolisticLandmarker`](https://ai.google.dev/edge/mediapipe/solutions/vision/holistic_landmarker) (`holistic_landmarker.task` ~13.7 MB, 543–553 จุด) แต่ยังมีประเด็นบั๊กเฉพาะแพลตฟอร์มและกินพลังประมวลผลสูงกว่า `PoseLandmarker` Lite (~5.5–5.8 MB) มาก **ห้าม** รัน Pose + Hand + Face แยก 3 ตัวพร้อมกันบน iPad
4. **MediaPipe `ImageSegmenter` บน iOS Safari มีกับดัก 2 จุดใหญ่:** (ก) โมเดลหลายคลาส (`selfie_multiclass`) มีบั๊ก category mask สลับคลาสเมื่อใช้ `delegate: "GPU"` บน iOS Safari ([`mediapipe#6142`](https://github.com/google-ai-edge/mediapipe/issues/6142)) จึงควรใช้ `selfie_segmenter_landscape.tflite` (~250 KB) + `confidenceMasks` แทน และ (ข) ต้องเรียก `mask.close()` ทุกเฟรมเพื่อป้องกัน WASM/WebGL memory leak ([`mediapipe#6193`](https://github.com/google-ai-edge/mediapipe/issues/6193))
5. **Vercel รองรับ WebSockets แล้ว แต่ยังไม่เหมาะเป็นห้องโหวตแบบไม่ต้องพึ่งส่วนเสริม:** แม้ [Vercel Functions Docs](https://vercel.com/docs/functions/websockets) จะรองรับ WebSockets ผ่าน Fluid Compute แล้ว แต่แผน Hobby จำกัด `maxDuration` ที่ **300 วินาที (5 นาที)** และ connection ผูกติดกับ function instance (ต้องต่อ Redis/pub-sub เพิ่มเพื่อแชร์ state ข้ามเครื่อง) — ดังนั้นสำหรับ Mode 1 การใช้ **Supabase Realtime Broadcast** (ตั้งค่าเร็วสุด ฟรี 200 concurrent connections) หรือ **Cloudflare Workers + Durable Objects (`PartyServer`)** (มีแผนฟรี SQLite DO + WebSocket Hibernation และคุม state ฝั่งเซิร์ฟเวอร์แท้จริง) เหมาะกว่ามาก
6. **หลีกเลี่ยง PeerJS / WebRTC สำหรับโหวตผ่าน Wi-Fi มหาวิทยาลัย:** เครือข่ายมหาวิทยาลัยมักใช้ Symmetric NAT หรือบล็อก UDP ทำให้ STUN ฟรีเชื่อมไม่ได้หากไม่มี TURN server (พร้อม fallback TCP/TLS พอร์ต 443)

### ตารางประเมินความเสี่ยงทั้ง 5 โหมดบน iPad Safari (iPad Risk Matrix)

| โหมด | ระดับความเสี่ยงบน iPad Safari | คอขวดทางเทคนิคหลัก (Main Bottleneck) | Tech Stack ต้นแบบที่แนะนำ | แผนสำรอง (Safe Fallback) เมื่อ iPad รุ่นเก่ากระตุก |
| :--- | :--- | :--- | :--- | :--- |
| **Mode 3: ใช้เสียง**<br>(Voice Interactive) | **Low (ต่ำ)** | การปลดล็อก `AudioContext` ด้วย user gesture, สวิตช์ปิดเสียง/AudioSession routing, เสียงรบกวนในห้องซ้อม | Web Audio API (`AnalyserNode`) + Canvas 2D + custom RMS / YIN pitch / adaptive clap detector | ลด `fftSize` (2048 → 1024), ใช้โหมด Volume + Frequency Bands (ปิด YIN pitch detection) |
| **Mode 1: เกมซอมบี้สแกน QR โหวต**<br>(Zombie QR Voting Game) | **Low–Medium (ต่ำ–กลาง)** | เสถียรภาพ WebSocket บน Wi-Fi มหาวิทยาลัย, โควตา fan-out message, การวาดบนจอ Retina (`devicePixelRatio`) | **Canvas 2D** (เบาและไม่เปิด WebGL context เพิ่ม) + **Supabase Realtime Broadcast** (หรือ **Cloudflare Durable Objects / PartyServer**) + QR library (`qrcode`) | จำกัด rate การ broadcast state (2–4 ครั้ง/วินาที) แทนส่งทุกเฟรม; คงความละเอียด Canvas ที่ DPR ≤ 1.5 |
| **Mode 2: พลังพิเศษจากการเคลื่อนไหว**<br>(Motion Superpowers) | **Medium (กลาง)** | ความเร็ว inference ของ Hand Landmarker (~7.5 MB) + ประสิทธิภาพ Canvas 2D หากใช้ `ctx.shadowBlur` | `@mediapipe/tasks-vision` (`HandLandmarker`, `runningMode: "VIDEO"`, `GPU` delegate) + Canvas 2D + pre-rendered glow sprites (`globalCompositeOperation = 'lighter'`) | ลดความละเอียดกล้องเหลือ 480×360, จำกัด `numHands: 1`, รัน inference 15–20 FPS แล้ว interpolate ตำแหน่งที่ 60 FPS, ลดจำนวน particle หรือสลับ `delegate: "CPU"` หาก WebGL มีปัญหา |
| **Mode 4: เงาสวนทางกับเจ้าของร่าง**<br>(Contrary Shadow: Silhouette + Cutout) | **Medium–High (กลาง–สูง)** | GPU→CPU readback (`getAsFloat32Array`/`Uint8Array`), หน่วยความจำ Ring Buffer สำหรับดีเลย์, บั๊ก WebGL/memory leak บน iOS Safari (`#6142`, `#6193`) | `ImageSegmenter` (`selfie_segmenter_landscape.tflite` ~250 KB, `outputConfidenceMasks: true`) + Canvas 2D compositing (`destination-in`) หรือ WebGL shader (`getAsWebGLTexture()`) + downscaled frame ring buffer | ลดความละเอียด buffer เฟรมย้อนหลัง (เช่น 320×180 ที่ 15 FPS), ลดจำนวนเฟรมดีเลย์, ใช้เฉพาะเงาดำ (Silhouette) เมื่อ RAM ตึง หรือ fallback ไป `delegate: "CPU"` |
| **Mode 5: ตัวละครเสมือน**<br>(Virtual Avatar) | **High (สูง)** หากเป็น 3D VRM<br>**Medium (กลาง)** หากเป็น 2D Puppet | รัน MediaPipe WebGL2 + Three.js WebGL2 (`MToon`, `SpringBone`, texture 2K–4K) พร้อมกันในแท็บเดียว; KalidoKit deprecated | **ระยะ 1 (แนะนำ):** `PoseLandmarker` Lite (~5.5 MB) + **2D Articulated Puppet** บน Canvas 2D<br>**ระยะ 2 (ต่อยอด):** `@pixiv/three-vrm` + custom lightweight `worldLandmarks` solver (ไม่ใช้ KalidoKit) | กลับไปใช้ **2D Rigged Puppet** บน Canvas 2D (ใช้เพียง 1 WebGL context ของ MediaPipe), ปิด Face/Hand tracking เหลือเฉพาะ 33 จุด Pose Lite, บีบ texture VRM ≤ 512–1024px และ DPR ≤ 1.5 |

---

## 2. ข้อจำกัดแกนหลักของแพลตฟอร์ม iPadOS Safari (WebKit)

### 2.1 `getUserMedia` (กล้องและไมโครโฟน)

* **บังคับ Secure Context (HTTPS):** ตามมาตรฐาน [W3C Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/) และ [MDN `MediaDevices.getUserMedia()`](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) WebKit จะเปิดให้ใช้ `navigator.mediaDevices.getUserMedia()` เฉพาะบน **HTTPS** หรือ `http://localhost` / `http://127.0.0.1` เท่านั้น หากนักศึกษาเปิดจาก IP วง LAN แบบ `http://192.168.x.x` บน iPad ค่า `navigator.mediaDevices` จะเป็น `undefined` หรือถูกปฏิเสธทันที (จึงควรทดสอบผ่าน HTTPS preview URL เช่น Vercel หรือ HTTPS tunnel ตั้งแต่ต้น)
* **บังคับแอตทริบิวต์ `<video autoplay playsinline muted>`:** บน iOS/iPadOS Safari หากขาด `playsinline` (และ `muted` สำหรับ autoplay) เว็บเบราว์เซอร์จะบังคับเปิดวิดีโอแบบ fullscreen player หรือบล็อกการเล่น stream ทำให้ดึงเฟรมเข้า Canvas/MediaPipe ไม่ได้ (ต้องตั้งค่าทั้งใน HTML markup และ `video.setAttribute('playsinline', '')` หากสร้างด้วย JS)
* **การสลับกล้องหน้า/หลัง (`facingMode`):** ใช้ [`MediaTrackConstraints.facingMode`](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/facingMode) เป็น `'user'` (กล้องหน้า) หรือ `'environment'` (กล้องหลัง) **ข้อควรระวัง:** หลีกเลี่ยง `{ facingMode: { exact: 'environment' } }` โดยไม่มี fallback เพราะหากอุปกรณ์ไม่รองรับ Safari จะโยน [`OverconstrainedError`](https://developer.mozilla.org/en-US/docs/Web/API/OverconstrainedError) ควรส่งเป็น `{ facingMode: { ideal: 'user' } }` หรือจับ error เพื่อ fallback ไป `{ video: true }` นอกจากนี้ตั้งแต่ [Safari 17.0 / iPadOS 17](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/) WebKit รองรับกล้อง USB ภายนอกที่เสียบกับ iPad ผ่าน `enumerateDevices()` และ `getUserMedia()` ด้วย (มีประโยชน์มากเมื่อต่อยอดสู่เวทีจริง!)
* **พฤติกรรมการขอสิทธิ์ (Permission Lifecycle):**
  * การเรียก `getUserMedia()` ครั้งแรกจะขึ้น native prompt ของ Safari/iPadOS และควรเรียกเฉพาะเมื่อผู้ใช้กดปุ่มเข้าโหมดที่ใช้กล้อง/ไมค์ (ไม่ควรขอตั้งแต่หน้าแรก)
  * หากผู้ใช้กด **Don't Allow** Safari จะจำสถานะและคืน `NotAllowedError` ทันทีโดยไม่ถามซ้ำ ผู้ใช้ต้องไปเปิดเองใน Settings ของ Safari สำหรับโดเมนนั้น (UI ควรมีข้อความแนะนำวิธีแก้ชัดเจน)
  * **ข้อควรระวังเรื่อง Add to Home Screen (Standalone PWA):** WebKit Bugzilla เคยรายงานปัญหาความสม่ำเสมอของ permission persistence และ routing ในโหมด Home Screen web app ต่างจากแท็บ Safari ปกติ — สำหรับต้นแบบแนะนำให้เปิดผ่าน **แท็บ Safari ปกติ** ก่อน
* **การปิดกล้อง/ไมค์อย่างสะอาด (`track.stop()`):** เมื่อสลับโหมดหรือออกจากหน้าต้องวนลูปสั่ง [`MediaStreamTrack.stop()`](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/stop) ทุก track (`stream.getTracks().forEach(t => t.stop())`) และล้าง `video.srcObject = null` เพื่อให้จุดสีเขียว/ส้มของ iPadOS ดับลงและคืนฮาร์ดแวร์กล้องให้โหมดถัดไป (สำคัญมากเวลาสลับกล้องหน้า↔หลังบน iOS/iPadOS: ต้องหยุด track เดิมก่อนขอ stream ใหม่)

### 2.2 Web Audio API บน iPadOS Safari

* **สถานะ `suspended` และ User Gesture Unlock:** ตาม [MDN Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) และ [MDN `AudioContext.resume()`](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/resume) บน iOS/iPadOS Safari ออบเจกต์ `AudioContext` จะเริ่มต้นในสถานะ `'suspended'` และจะไม่ประมวลผลเสียง (ค่าจาก `AnalyserNode` จะเป็นศูนย์ทั้งหมด) จนกว่าจะสร้างหรือเรียก `await audioCtx.resume()` **ภายใน event handler ของการแตะหน้าจอโดยตรง** (เช่น `click` หรือ `touchend`)
* **`AnalyserNode` และความเข้ากันได้บน Safari:**
  * ตาม [W3C Web Audio API](https://www.w3.org/TR/webaudio/) และ [MDN `AnalyserNode`](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode) ค่า `fftSize` ต้องเป็นเลขยกกำลังของ 2 ตั้งแต่ `32` ถึง `32768` (ค่าเริ่มต้น `2048`)
  * [`getByteFrequencyData()`](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/getByteFrequencyData) รองรับตั้งแต่ iOS Safari 6+
  * [`getFloatTimeDomainData()`](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/getFloatTimeDomainData) (คืนค่า `Float32Array` ช่วง -1.0 ถึง 1.0 สำหรับคำนวณ RMS และ pitch detection แม่นยำ) รองรับตั้งแต่ **Safari 14.1 (macOS) / iOS & iPadOS Safari 14.5+** หากจำเป็นต้องรองรับ iPadOS ที่เก่ากว่า 14.5 ต้องมี fallback ไปใช้ `getByteTimeDomainData()` แทน
* **ข้อควรระวังเฉพาะ iOS/iPadOS เมื่อใช้ไมโครโฟนและเสียงออกพร้อมกัน:**
  * **Silent Switch & `navigator.audioSession`:** โดยปกติ Web Audio บน iOS/iPadOS ใช้ช่อง `ambient` ทำให้หากผู้ใช้เปิดโหมดเงียบ (Silent mode) เสียงสังเคราะห์/เสียงเอฟเฟกต์จาก Web Audio จะไม่ดังเลย ตั้งแต่ [Safari 16.4](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/) WebKit เพิ่ม **Audio Session API** (`navigator.audioSession`) ให้กำหนด `navigator.audioSession.type = 'playback'` (สำหรับโหมดเกมที่มีเสียงออก) หรือ `'play-and-record'` (หากรับไมค์พร้อมเล่นเสียง) เพื่อหลีกเลี่ยงการเงียบหรือการลดเสียง (volume ducking) และลดปัญหาเสียงสลับช่องออกเมื่อเริ่ม `getUserMedia`
  * **Hardware DSP (`echoCancellation`, `noiseSuppression`, `autoGainControl`):** เมื่อใช้ไมค์สำหรับวิเคราะห์เสียงร้อง/ปรบมือใน Mode 3 การเปิด `autoGainControl` และ `noiseSuppression` จะบีบความต่างระหว่าง "กระซิบ" กับ "ตะโกน" และอาจตัดเสียงปรบมือทิ้งเป็นเสียงรบกวน ควรตั้ง `{ ideal: false }` (ใช้ `ideal` แทน `exact` เพื่อกัน `OverconstrainedError`) และ **ต้องทดสอบบน iPad จริง** เพราะ WebKit บน iOS/iPadOS บางรุ่นยังคงใช้ตัวกรองเสียงระดับฮาร์ดแวร์บางส่วนแม้ปิด constraint แล้วก็ตาม
  * **ห้ามต่อ mic เข้า `audioCtx.destination`:** ใน Mode 3 ให้ต่อ `MediaStreamAudioSourceNode -> AnalyserNode` เท่านั้น **ไม่ต่อออกลำโพง** เพื่อป้องกันเสียงหอน (acoustic feedback) ในห้องซ้อม

### 2.3 Canvas 2D / WebGL / WebGL2 / WebGPU / WASM และความเสี่ยงหน่วยความจำบน iPad

* **สถานะการรองรับตามเวอร์ชัน Safari / iPadOS (จาก WebKit Release Notes):**
  * **WebGL 2:** เปิดใช้งานเป็นค่าเริ่มต้นตั้งแต่ [Safari 15](https://webkit.org/blog/12029/new-webkit-features-in-safari-15/) — **ใช้เป็นฐานมาตรฐานที่ปลอดภัยสำหรับ MediaPipe GPU delegate และ Three.js**
  * **`OffscreenCanvas` (2D), WebAssembly 128-bit SIMD, และ `AudioSession`:** เพิ่มใน [Safari 16.4](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/) (WASM SIMD ช่วยเร่ง MediaPipe CPU/XNNPACK delegate อย่างมาก)
  * **`OffscreenCanvas` (WebGL) และ USB Camera:** เพิ่มใน [Safari 17.0](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/)
  * **WebGPU:** ทดสอบใน Safari Technology Preview และเริ่มทยอยเปิดใช้งานบน Safari รุ่นใหม่ ([WebKit Blog](https://webkit.org/blog/)) แต่ยังไม่ครอบคลุม iPad รุ่นเก่าหรือ iPadOS เวอร์ชันก่อนหน้า **ไม่ควรพึ่ง WebGPU เป็นข้อกำหนดบังคับสำหรับต้นแบบนี้**
* **ขีดจำกัด WebGL Context และ Context Loss:**
  * iOS/iPadOS Safari จำกัดจำนวน active WebGL context (มักอยู่ที่ประมาณ 8–16 context รวมทุกแท็บ) การสร้างและทำลาย canvas/context ซ้ำ ๆ หรือ resize canvas บ่อย ๆ อาจทำให้ backing store ค้างในหน่วยความจำและเกิด `WebGL: context lost`
  * เมื่อผู้ใช้สลับแท็บ ย่อ Safari หรือล็อกหน้าจอ iPadOS จะยึดทรัพยากร GPU คืนอย่างรวดเร็ว ทำให้ WebGL context หลุดเมื่อกลับมา ต้องดักจับอีเวนต์ [`webglcontextlost` / `webglcontextrestored`](https://developer.mozilla.org/en-US/docs/Web/API/WebGLContextEvent) (`event.preventDefault()`) และดัก `document.visibilitychange` เพื่อหยุดลูปและกู้คืนอย่างนุ่มนวล
* **เพดาน RAM ของโปรเซส `WebContent` และ Gigacage:**
  * แม้ iPad Pro จะมี RAM 8–16 GB แต่ WebKit กักแต่ละแท็บไว้ในโปรเซส `WebContent` ที่มีเพดาน RAM เฉพาะ (iPad รุ่นเริ่มต้นที่มี RAM 3–4 GB จะยิ่งชนเพดานเร็วมาก) และระบบความปลอดภัย *Gigacage* ของ WebKit จำกัดขนาด contiguous memory allocation (เช่น TypedArray / WASM linear memory) ที่ราว 2 GB
  * การโตของหน่วยความจำ WASM (`memory.grow()`) หรือการสะสม texture/bitmap โดยไม่ปล่อย สามารถทำให้แท็บ Safari **แครช/รีโหลดหน้าเองทันที (OOM / Jetsam)**
* **ข้อสรุปเชิงสถาปัตยกรรมสำหรับเว็บ SPA ที่มี 5 โหมด:**
  * ใช้ **Dynamic Import / Lazy Load** โหลดโค้ดและโมเดล AI เฉพาะตอนเปิดโหมดนั้น
  * บังคับให้มีโหมดที่รันอยู่ **เพียง 1 โหมดต่อครั้ง**
  * สร้าง lifecycle teardown มาตรฐานทุกครั้งที่ออกจากโหมด: ยกเลิก `requestAnimationFrame` → สั่ง `.close()` บน MediaPipe task & `MPMask` → สั่ง `track.stop()` บนกล้อง/ไมค์ → สั่ง `audioCtx.close()` → สั่ง `renderer.dispose()` + `forceContextLoss()` (ถ้ามี Three.js/WebGL)

---

## 3. MediaPipe Tasks Vision (`@mediapipe/tasks-vision`) บนเว็บและ iPad Safari

### 3.1 ภาพรวมการทำงานบน Web JS

แพ็กเกจ [`@mediapipe/tasks-vision`](https://github.com/google-ai-edge/mediapipe) รันโมเดล TensorFlow Lite (quantized `float16`) ในเบราว์เซอร์ผ่าน WebAssembly (WASM) และเลือกฮาร์ดแวร์ผ่าน `baseOptions.delegate`:
* **`delegate: "GPU"`:** ใช้ WebGL2 ในการรัน inference เร็วกว่า CPU หลายเท่าสำหรับวิดีโอแบบเรียลไทม์ แต่มีความเสี่ยงเรื่อง WebGL context loss และบั๊ก shader เฉพาะของ iOS Safari
* **`delegate: "CPU"`:** รันผ่าน WASM + XNNPACK (ได้อานิสงส์จาก WASM SIMD บน Safari 16.4+) ช้ากว่า GPU แต่เสถียรกว่าและไม่ชนกับ WebGL driver ของ WebKit — **ควรทำกลไก Fallback ไป `CPU` ไว้เสมอ**

**ข้อสำคัญเรื่อง `runningMode` บนเว็บ:** ตามเอกสารทางการของ [Google AI Edge Hand Landmarker for Web](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js) แม้ MediaPipe ข้ามแพลตฟอร์มจะมี 3 โหมด (`IMAGE`, `VIDEO`, `LIVE_STREAM`) แต่ **Web Tasks ทำงานแบบ synchronous บน main thread** ดังนั้นสำหรับกล้องเว็บแคมสด Google แนะนำอย่างเป็นทางการให้ใช้ **`runningMode: "VIDEO"` ร่วมกับ `requestAnimationFrame`** โดยตรวจ `if (video.currentTime !== lastVideoTime)` และส่ง monotonic timestamp (`performance.now()`) เพื่อหลีกเลี่ยงการคิวเฟรมค้าง

### 3.2 ตารางเปรียบเทียบโมเดล MediaPipe สำหรับ Stage Lab

| Task (`@mediapipe/tasks-vision`) | ไฟล์โมเดลหลัก (FP16) | ขนาดไฟล์โดยประมาณ | เอาต์พุตหลัก | โหมดที่ใช้ | ความเหมาะสมบน iPad Safari |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Hand Landmarker** ([Docs](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js)) | `hand_landmarker.task` | ~7.5 MB | 21 จุด 3D ต่อมือ + ซ้าย/ขวา | Mode 2 | **ดี** (เริ่มที่ `numHands: 1` แล้วค่อยขยายเป็น `2` หลังวัด FPS) |
| **Image Segmenter — Selfie (Square)** ([Docs](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter/web_js)) | `selfie_segmenter.tflite` | **~250 KB** | Mask คน 256×256 (0=ฉากหลัง, 1=คน) | Mode 4 | **ดีมาก** (เล็กและเร็วมาก เหมาะกับกล้องแนวตั้ง/จัตุรัส) |
| **Image Segmenter — Selfie Landscape** ([Docs](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter/web_js)) | `selfie_segmenter_landscape.tflite` | **~250 KB** | Mask คน 144×256 (16:9) | Mode 4 | **แนะนำสูงสุดสำหรับ iPad แนวนอน** (ประหยัดพลังประมวลผลที่สุด) |
| **Image Segmenter — Selfie Multiclass** ([Docs](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter/web_js)) | `selfie_multiclass_256x256.tflite` | ~16.4 MB | 6 คลาส (พื้นหลัง, ผม, ผิวกาย, ใบหน้า, เสื้อผ้า, อื่น ๆ) | Mode 4 (ไม่แนะนำในต้นแบบ) | **เสี่ยงสูงบน iPad:** ใหญ่กว่า 65 เท่า และมีบั๊ก GPU delegate สลับคลาสบน iOS Safari ([`#6142`](https://github.com/google-ai-edge/mediapipe/issues/6142)) |
| **Pose Landmarker** ([Docs](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js)) | `pose_landmarker_lite.task`<br>`pose_landmarker_full.task`<br>`pose_landmarker_heavy.task` | **~5.5–5.8 MB (Lite)**<br>~9.4 MB (Full)<br>~30.7 MB (Heavy) | 33 จุดโครงกระดูก 3D (`landmarks` + `worldLandmarks`) + เลือกเปิด `outputSegmentationMasks: true` ได้ | Mode 5 (และ Mode 2/4 เสริม) | **แนะนำ Lite** สำหรับต้นแบบบน iPad; **หลีกเลี่ยง Heavy** (~30.7 MB ช้าและหนัก RAM เกินไป) |
| **Face Landmarker** ([Docs](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js)) | `face_landmarker.task` | ~3.6–3.8 MB | 478 จุดใบหน้า + ม่านตา + 52 Blendshapes (สีหน้า) | Mode 5 (เสริม) | **ดีเมื่อรันเดี่ยว** แต่ถ้ารันคู่ Pose+Hand จะเริ่มหนัก |
| **Holistic Landmarker** ([Docs](https://ai.google.dev/edge/mediapipe/solutions/vision/holistic_landmarker)) | `holistic_landmarker.task` | ~13.7 MB | รวม Pose (33) + Face (468/478) + 2 Hands (42) = 543–553 จุด | Mode 5 (ตัวเลือก) | **ต้องทดสอบบนเครื่องจริง:** แทนที่ `@mediapipe/holistic` รุ่นเก่าที่ถูกเลิกใช้แล้ว แต่หนักกว่า Pose Lite ชัดเจนและยังมี issue เฉพาะแพลตฟอร์ม (เช่น กรณีหาหน้าไม่เจอ / `outputFaceBlendshapes` กับ GPU) |

### 3.3 ประเด็นเฉพาะของ `ImageSegmenter`: `categoryMask` vs `confidenceMasks` และ `MPMask`

* **`outputCategoryMask: true`:** คืน `Uint8Array` เป็นเลขคลาสแบบขาดตอน (เช่น 0 หรือ 1) ทำให้ขอบตัวคนหยักเป็นขั้นบันได (aliased) เมื่อนำมาตัดแปะเป็นตัวแสดงอีกคน
* **`outputConfidenceMasks: true`:** คืนค่าความมั่นใจแบบ `Float32` ช่วง `0.0` ถึง `1.0` ต่อพิกเซล ทำให้ทำขอบเบลอเนียน (soft alpha feathering) ได้สวยกว่ามากทั้งสำหรับเงาดำและภาพตัดตัวคน
* **ต้นทุนการแปลงข้อมูลของ `MPMask`:** เอกสารและซอร์สโค้ด MediaPipe ระบุว่า `MPMask` สามารถเก็บข้อมูลได้ทั้ง `WebGLTexture`, `Uint8Array`, หรือ `Float32Array` (ตรวจได้ด้วย `hasWebGLTexture()`, `hasUint8Array()`, `hasFloat32Array()`) หากใช้ `delegate: "GPU"` ผลลัพธ์จะอยู่บน GPU เป็น `WebGLTexture` อยู่แล้ว — การเรียก `getAsUint8Array()` หรือ `getAsFloat32Array()` จะบังคับทำ **GPU-to-CPU readback** ซึ่งมีต้นทุนสูงบนมือถือ ในขณะที่ `getAsWebGLTexture()` คงข้อมูลไว้บน GPU ได้เลย
* **บังคับปิด `MPMask` ทุกเฟรม:** เมื่อใช้ `segmentForVideo(video, timestamp, (result) => { ... })` ต้องเรียก `mask.close()` (หรือ `result.close()`) ใน `finally` ทุกครั้ง (และหากดึงผลแบบ return value โดยไม่ใช้ callback MediaPipe จะทำ deep copy ที่กิน RAM พุ่งเร็วมาก)

### 3.4 ปัญหาที่บันทึกไว้ใน `google-ai-edge/mediapipe` บน iOS/iPadOS Safari

* **[Issue #6142](https://github.com/google-ai-edge/mediapipe/issues/6142):** `ImageSegmenter` กับโมเดล multiclass บน iOS Safari เมื่อใช้ `delegate: "GPU"` ให้ค่าคลาสสลับกัน (category scrambling) เมื่อเทียบกับเดสก์ท็อปหรือ CPU delegate
* **[Issue #5122](https://github.com/google-ai-edge/mediapipe/issues/5122):** WebGL context สูญหายเมื่อ Safari บน iOS ถูกพับลงพื้นหลัง ทำให้ MediaPipe error หรือค้างเมื่อกลับมา ต้องดัก `visibilitychange` + `webglcontextlost` และสร้าง instance ใหม่
* **[Issue #6193](https://github.com/google-ai-edge/mediapipe/issues/6193):** ปัญหาหน่วยความจำเพิ่มขึ้นเรื่อย ๆ (memory leak) ใน `@mediapipe/tasks-vision` เมื่อรันต่อเนื่องเป็นเวลานาน (~10+ นาที) บนอุปกรณ์พกพา
* **[Issue #4835](https://github.com/google-ai-edge/mediapipe/issues/4835):** ข้อผิดพลาดระหว่างเริ่มต้น WebGL/WASM บน WebKit (`null is not an object (evaluating 't.alpha')`) ในบางสภาพแวดล้อม/โหมดประหยัดพลังงาน
* **การรัน Pose + Hand + Face พร้อมกัน 3 ตัว:** ไม่แนะนำบน iPad Safari เพราะต้องรัน 3 pipeline แยกกันทุกเฟรม (เพิ่มทั้ง latency, ความร้อน และโอกาสชนขีดจำกัด WebGL/RAM) หากต้องการทั้งตัวและมือ/หน้าให้เริ่มจาก **`PoseLandmarker` Lite ตัวเดียว** ก่อน หรือทดสอบ **`HolisticLandmarker`** (1 pipeline) หรือใช้เทคนิค **Staggered Inference** (เช่น รัน Pose ทุกเฟรม แต่รัน Face/Hand สลับเฟรมเว้นเฟรม)
* **การคืนทรัพยากร (`.close()`):** ทุกครั้งที่ออกจากโหมดหรือ unmount component ต้องเรียก `landmarker.close()` / `segmenter.close()` เพื่อปล่อย C++ WASM heap และ WebGL handles ([Pose Landmarker Web Docs](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js))

---

## 4. วิเคราะห์เชิงเทคนิค Mode 4: เงาสวนทางกับเจ้าของร่าง (Contrary Shadow)

ผู้ใช้ต้องการให้ Mode 4 แสดงผลได้ **ทั้ง 2 รูปแบบ**:
1. **เงาสีดำ (Black Silhouette)** ของนักแสดง
2. **ภาพตัดตัวนักแสดงแบบสด (Live Performer Cutout Copy)** ที่ขยับสวนทาง/ดีเลย์/แยกตัวออกจากร่างจริง

### 4.1 ไปป์ไลน์การเรนเดอร์ทั้ง "เงาดำ" และ "ร่างตัดแปะสด" บน iPad

ใช้ `ImageSegmenter` โมเดล **`selfie_segmenter_landscape.tflite`** (~250 KB, input 144×256) กับ `outputConfidenceMasks: true` เป็นแกนหลัก (หมายเหตุ: หากต้องการทั้งโครงกระดูกเพื่อจับความเร็วท่าทางและ mask ในครั้งเดียว `PoseLandmarker` Lite ก็มีออปชัน [`outputSegmentationMasks: true`](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js) แต่ขนาดโมเดลใหญ่กว่าถึง ~22 เท่า จึงแนะนำ `selfie_segmenter_landscape` ก่อนสำหรับ Mode 4)

#### แนวทาง A: Canvas 2D Compositing Pipeline (ทำต้นแบบไวที่สุด ไม่เพิ่ม WebGL context)
อ้างอิง [`CanvasRenderingContext2D.globalCompositeOperation`](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation):
1. **สร้าง Alpha Mask Canvas (ขนาดเล็ก 144×256):** อ่าน `confidenceMasks[0].getAsFloat32Array()` (หมายเหตุ: ความละเอียด 144×256 = 36,864 พิกเซลเท่านั้น จึงอ่านกลับ CPU ค่อนข้างเร็วกว่าเฟรม HD มาก แต่ต้องวัดเวลาจริงบน iPad) แล้วแปลงค่าความมั่นใจเป็นช่อง Alpha (0–255) บน `maskCanvas` (สามารถทำ smoothstep เช่น `[0.35..0.75] -> [0..255]` เพื่อตัดสัญญาณรบกวนขอบ)
2. **สร้างภาพตัดตัวนักแสดง (Cutout Copy) บน `cutoutCanvas` (ขนาดกลาง เช่น 480×270):**
   * วาดเฟรม `<video>` ลง `cutoutCanvas`
   * ตั้ง `ctx.globalCompositeOperation = 'destination-in'`
   * วาด `maskCanvas` ทับลงไป (Canvas 2D จะทำ bilinear upscaling ให้อัตโนมัติ ทำให้ขอบนุ่มขึ้นฟรี!) → ได้ภาพตัวนักแสดงพื้นหลังโปร่งใส
   * รีเซ็ต `ctx.globalCompositeOperation = 'source-over'`
3. **สร้างเงาสีดำ (Black Silhouette) บน `silhouetteCanvas`:**
   * วาด `maskCanvas` ลงไป (หรือใช้รูปจาก `cutoutCanvas`)
   * ตั้ง `ctx.globalCompositeOperation = 'source-in'`
   * เติมสี่เหลี่ยมสีดำ (`#000000`) หรือสีเรืองแสงตามธีมเวที → ได้เงาทึบขอบเนียนพร้อมเอาไปเอียง (`skew`/`transform`) หรือปรับ `globalAlpha`
4. **Ring Buffer สำหรับดีเลย์/ย้อนกลับ (Time-Delayed & Rebel Echo):**
   * เก็บสำเนาของ `cutoutCanvas` (หรือ `silhouetteCanvas`) ย้อนหลัง $N$ เฟรมไว้ใน circular buffer
   * **คณิตศาสตร์ RAM ที่ต้องระวังบน iPad:**
     * เก็บ 45 เฟรม (ดีเลย์ 1.5 วินาที @ 30 FPS) ที่ **1280×720** RGBA = `45 × 1280 × 720 × 4` ≈ **166 MB** (เสี่ยง OOM บน iPad รุ่นเล็กเมื่อรวมกับ MediaPipe!)
     * เก็บ 45 เฟรม ที่ **480×270** (หรือ 320×180) RGBA = `45 × 480 × 270 × 4` ≈ **23.3 MB** (หรือเพียง **10.4 MB** ที่ 320×180!) — ปลอดภัยกว่ามหาศาลและดูสวยพอมากสำหรับเงา/ร่างกึ่งโปร่งแสง
   * หากเก็บเป็น `ImageBitmap` (`createImageBitmap(cutoutCanvas)`) **ต้องเรียก `oldBitmap.close()` ทุกครั้งที่วนทับช่องเดิม** เพื่อป้องกันหน่วยความจำรั่ว

#### แนวทาง B: WebGL Fragment Shader Pipeline (เร็วสุด ไม่มี GPU→CPU readback)
* ใช้ `mask.getAsWebGLTexture()` จาก `MPMask` ส่งเข้า fragment shader คู่กับ `<video>` texture แล้วคำนวณสีเงาดำ + ร่างตัดแปะ + การพลิกแกน/เลื่อนตำแหน่งใน GPU รวดเดียว
* **ข้อดี:** ไม่เสียเวลา `gl.readPixels` ลื่นมากแม้บนความละเอียดสูง
* **ข้อเสีย:** เขียนและดีบักช้ากว่า Canvas 2D, ต้องจัดการแชร์ WebGL context ให้ดี (หรือใช้ canvas ที่ส่งเข้า `VisionTaskOptions.canvas` ร่วมกัน) — แนะนำเป็นแผนอัปเกรดหากแนวทาง A ช้ากว่า 20 FPS บน iPad เป้าหมาย

#### เคล็ดลับฉากหลังที่สำคัญมากสำหรับการแสดง (Clean Plate vs Digital Stage)
เมื่อ "ร่างตัดแปะ" ขยับแยกออกจากร่างจริง ถ้าพื้นหลังยังเป็นวิดีโอกล้องสด ผู้ชมจะเห็น **นักแสดงตัวจริง + ร่างตัดแปะอีกคน** ยืนอยู่ด้วยกัน (ซึ่งจริง ๆ แล้วเท่มากเหมือนแยกร่าง!) แต่หากต้องการลบตัวจริงออกหรือให้เงาเดินอยู่บนฉากเปล่า ๆ จะต้องมีปุ่ม **"จับภาพฉากหลังเปล่า (Capture Clean Background)"** ก่อนนักแสดงเดินเข้าเฟรม หรือวางทั้งร่างจริงและเงาสวนทางลงบน **พื้นหลังดิจิทัลของเวที** (เช่น พื้นหลังดำ/แสงสปอตไลต์)

### 4.2 ขอบเขตที่ชัดเจน: อะไรทำได้เร็วและเนียนบน iPad vs อะไรทำไม่ได้จาก 2D Cutout

| ประเภทเอฟเฟกต์ "เงาสวนทาง" | ทำได้จริง & เร็วบน iPad หรือไม่? | คำอธิบายเชิงเทคนิค |
| :--- | :--- | :--- |
| **1. กลับด้านซ้าย–ขวา / เดินสวนทาง (Horizontal Mirror & Opposite Offset)** | **ได้ & เร็วมาก** | ใช้ `ctx.scale(-1, 1)` หรือคำนวณจุดศูนย์กลางมวลของ mask ($c_x$) แล้วเลื่อนเงา/ร่างตัดแปะไปฝั่งตรงข้าม (`width - cx`) — นักแสดงเดินซ้าย เงาเดินขวา! |
| **2. ดีเลย์ตามหลัง / ย้อนเวลา / ชะงักค้าง (Time-Delayed Ring Buffer & Freeze Detach)** | **ได้ & เร็ว** | อ่านเฟรมจาก Ring Buffer ย้อนหลัง 0.5–2 วินาที, เล่นย้อนกลับ (reverse burst) เมื่อนักแสดงหยุดนิ่ง, หรือแช่แข็งเงาไว้ที่เดิมขณะที่ตัวจริงเดินหนี |
| **3. เงาดื้อรั้น / สปริงหนี / ขยายใหญ่ข่มขวัญ (Autonomous Physics Drift & Scale)** | **ได้ & เร็วมาก** | ผูกตำแหน่ง/มุมเอียง/ขนาดของเงาหรือร่างตัดแปะเข้ากับสมการ spring-damper ให้พุ่งเกินระยะ (overshoot), ลอยขึ้น, เอียงสวน หรือค่อย ๆ ขยายใหญ่กว่าตัวจริง |
| **4. แยกเงา 2 ชั้น (Live Cutout + Black Silhouette)** | **ได้ & เร็ว** | เช่น ตัวจริงอยู่ขวา, ร่างตัดแปะสดสะท้อนสวนทางอยู่ซ้าย, และเงาดำทอดยาวดีเลย์ตามหลังอีก 1 วินาที |
| **5. สั่งให้ภาพตัดแปะวิดีโอสด "ทำท่าแขนขาคนละท่ากับตัวจริงในขณะนั้น"** (เช่น ตัวจริงปล่อยแขนลง แต่ร่างตัดแปะสดชูมือขึ้น/กอดอกพร้อมกัน) | **ทำไม่ได้แม่นยำจาก 2D Cutout เฟรมเดียว** | ภาพตัดแปะ 2 มิติมีเพียงพิกเซลที่กล้องเห็นในท่านั้น (หรือท่าที่เคยทำในอดีตไม่กี่วินาทีจาก Ring Buffer) การสร้างพิกเซลแขนขาในท่าใหม่ที่ไม่เคยถ่ายไว้ต้องใช้ Generative Video AI (ช้าเกินเรียลไทม์บน iPad) หรือเปลี่ยนไปใช้ **ตัวละครที่มีโครงกระดูก (Mode 5)** หรือ **คลิปที่บันทึกไว้ล่วงหน้า** แทน |
| **6. หมุนร่างตัดแปะให้เห็นด้านหลัง/ด้านข้างที่ไม่หันเข้ากล้อง** | **ทำไม่ได้จากกล้องตัวเดียว** | กล้อง iPad ตัวเดียวให้ข้อมูลภาพ 2 มิติจากมุมมองเดียว ไม่สามารถสร้างพื้นผิวด้านหลังตัวนักแสดงแบบเรียลไทม์ได้ |

> **วิธีแก้เชิงออกแบบการแสดงสำหรับข้อ 5:** หากอยากให้ "เงาดำ" ทำท่าคนละท่ากับตัวจริงในเสี้ยววินาทีเดียวกันจริง ๆ สามารถใช้ **Mode 4 แบบผสม (Hybrid)** โดยให้เงาดำในจังหวะ "เงากบฏ" สลับไปวาดจาก **2D Rigged Silhouette** (เหมือน Mode 5 แต่ระบายสีดำทึบ) หรือเล่น **เฟรมที่บันทึกท่ากบฏไว้ใน Ring Buffer** ตอนนักแสดงเคยชูมือเมื่อ 3 วินาทีก่อน — เทคนิคนี้ลื่นบน iPad และหลอกสายตาบนเวทีได้ดีมาก!

---

## 5. วิเคราะห์เชิงเทคนิค Mode 5: ตัวละครเสมือนสะท้อนการเคลื่อนไหว (Virtual Avatar)

### 5.1 เปรียบเทียบ 2 แนวทางหลักสำหรับ iPad Safari

#### แนวทางที่ 1: 2D Rigged Puppet / Stylized 2D Character บน Canvas 2D
* **กลไก:** ใช้ MediaPipe [`PoseLandmarker`](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js) (รุ่น **Lite ~5.5–5.8 MB**) ดึงพิกัดข้อต่อ 33 จุด (`landmarks`) ในทุกเฟรม แล้วคำนวณมุมแต่ละท่อนแขน/ขา/ลำตัวด้วย `Math.atan2` เพื่อหมุนและวาดชิ้นส่วนตัวละคร 2 มิติ (SVG/PNG sprites หรือ vector paths) ลงบน Canvas 2D (สามารถเสริม `FaceLandmarker` ~3.8 MB เพื่อขยับตา/ปาก หรือใช้แค่ตำแหน่งจมูก/หู/ไหล่จาก Pose 33 จุดเพื่อหมุนศีรษะแบบประหยัดพลัง)
* **ข้อดีบน iPad Safari:**
  * ใช้ **WebGL context เพียง 1 ตัว** (ของ MediaPipe เอง) การวาดตัวละครอยู่บน Canvas 2D จึงไม่แย่ง GPU shader/VRAM กับโมเดล AI
  * โหลดไว ไม่ต้องโหลดไฟล์ `.vrm` ขนาด 5–20 MB และไม่มีปัญหา `MToon` shader หรือ `SpringBone` ค้าง
  * ปรับสไตล์ให้เข้ากับศิลปะการแสดงได้หลากหลายและดู "ตั้งใจออกแบบ" มาก (เช่น หุ่นหนังตะลุง/หุ่นเงาประยุกต์, ร่างเส้นแสงนีออน, ตัวละครกระดาษตัด, สัตว์ประหลาด/ภูตที่มีปีกหรือหางขยับตามไหล่และสะโพก)
  * ไม่ติดปัญหา KalidoKit ที่ถูก deprecated
* **ข้อจำกัด:** เป็นการเคลื่อนไหวบนระนาบ 2 มิติ หากนักแสดงหันข้างสุดหรือยื่นมือพุ่งตรงเข้ากล้องอาจดูแบนกว่า 3 มิติ (บรรเทาได้ด้วยการนำค่า `z` ของ landmark มาจัดลำดับการวาดหน้า-หลัง และปรับ scale เล็กน้อย)

#### แนวทางที่ 2: 3D VRM Avatar (`@pixiv/three-vrm` + `three`)
* **สถานะไลบรารีจากแหล่งปฐมภูมิ:**
  * [`@pixiv/three-vrm`](https://github.com/pixiv/three-vrm) ยังคงได้รับการพัฒนาอย่างต่อเนื่อง รองรับมาตรฐาน VRM 0.x และ VRM 1.0 บน Three.js
  * **คำเตือนเรื่อง KalidoKit:** คลังโค้ด [`yeemachine/kalidokit`](https://github.com/yeemachine/kalidokit) ระบุชัดเจนใน README ว่า **deprecated อย่างเป็นทางการแล้ว** และถูกเขียนขึ้นสำหรับโครงสร้างผลลัพธ์ของ MediaPipe/TFJS รุ่นเก่า หากจะใช้กับ `@mediapipe/tasks-vision` ต้องเขียน adapter แปลงโครงสร้าง `worldLandmarks` + `landmarks` เอง หรือเขียน **Custom Bone Retargeting Solver** ขนาดเล็กที่แปลงเวกเตอร์จาก `PoseLandmarker.worldLandmarks` (พิกัด 3 มิติหน่วยเมตรอิงจุดกึ่งกลางสะโพก) ไปเป็น quaternion ของกระดูก Humanoid ใน `@pixiv/three-vrm` โดยตรง (ส่วนสีหน้า 52 `faceBlendshapes` จาก `FaceLandmarker` สามารถ map เข้า VRM ExpressionManager เช่น `blinkLeft`, `blinkRight`, `aa`, `happy` ได้ตรงตัวกว่ามาก)
* **ภาระ GPU และหน่วยความจำบน iPad Safari:**
  * ต้องเปิด **2 WebGL2 contexts พร้อมกัน** (MediaPipe GPU delegate + Three.js WebGLRenderer)
  * เฉดเดอร์ **MToon** ของ VRM, ฟิสิกส์ผม/เสื้อผ้า **VRMSpringBone** ที่คำนวณบน CPU ทุกเฟรม, และ texture atlas ขนาด 2K–4K ในโมเดล VRM ทั่วไป กินทั้ง GPU และ RAM สูงมากบน iOS/iPadOS Safari จนอาจกระตุกหรือทำให้แท็บแครช
  * **ข้อบังคับด้าน Optimization หากจะรัน 3D VRM บน iPad:**
    1. จำกัดความละเอียดจอ: `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))` (หรือ `1.5` บน iPad รุ่นเก่า)
    2. บีบอัด/ลดขนาด texture ในไฟล์ `.vrm` ให้ไม่เกิน **512×512 หรือ 1024×1024** และลด polygon count
    3. ปิด real-time shadow map (`castShadow = false`, `receiveShadow = false`) และใช้ไฟให้น้อยที่สุด
    4. ลดจำนวน/ความซับซ้อนของ SpringBone colliders และจำกัดแค่ **1 ตัวละครต่อฉาก**

### 5.2 คำแนะนำสำหรับต้นแบบและกลยุทธ์ Fallback

* **กลยุทธ์ 2 ขั้นที่ปลอดภัยที่สุด (Recommended):**
  1. **MVP (สร้างก่อนและรับรองว่าเล่นได้ลื่น):** ทำ **2D Articulated Theatrical Puppet** บน Canvas 2D ขับเคลื่อนด้วย `PoseLandmarker` Lite (~5.5 MB) + smoothing filter (เช่น 1€ Filter หรือ Exponential Moving Average) เพื่อให้การเคลื่อนไหวไม่สั่น — นักศึกษาการแสดงจะเห็นทันทีว่าตัวละครเสมือนเลียนแบบท่าทางทั้งตัวได้แบบเรียลไทม์
  2. **Stretch / 3D Showcase (เพิ่มทีหลังเมื่อทดสอบ iPad จริงผ่าน):** เพิ่มปุ่มสลับเป็น **3D VRM Avatar** 1 ตัวที่ปรับแต่ง texture ≤ 1024px แล้ว ใช้ `@pixiv/three-vrm` + custom lightweight bone solver (ไม่ต้องพึ่ง KalidoKit ที่เลิกพัฒนาแล้ว) พร้อม **Auto-Fallback** กลับไป 2D Puppet หากเฟรมเรตตกต่ำกว่า 15 FPS ต่อเนื่อง หรือเกิด `webglcontextlost`

---

## 6. วิเคราะห์เชิงเทคนิค Mode 1: เกมซอมบี้สแกน QR โหวตจากมือถือผู้ชม

### 6.1 ตรวจสอบความจริงเรื่อง WebSockets บน Vercel (อัปเดตจากเอกสารทางการ)

ข้อมูลเก่ามักระบุว่า Vercel Serverless Functions ไม่รองรับ WebSockets เลย แต่ตามเอกสารทางการล่าสุด [`vercel.com/docs/functions/websockets`](https://vercel.com/docs/functions/websockets):
* **Vercel Functions รองรับ WebSockets แบบ native แล้ว** ผ่านโครงสร้าง **Fluid Compute** (รองรับ `ws`, `Socket.IO` ฯลฯ และคิดราคาแบบ Active CPU)
* **แต่ยังมีข้อจำกัดสำคัญ 2 ข้อที่ทำให้ไม่เหมาะใช้เดี่ยว ๆ สำหรับห้องโหวตต้นแบบบน Hobby Plan:**
  1. **ตัดการเชื่อมต่อเมื่อครบ `maxDuration`:** บนแผน **Hobby** ฟังก์ชันที่เปิด Fluid Compute มีเพดานเวลาทำงานสูงสุด **300 วินาที (5 นาที)** เมื่อครบกำหนด connection จะหลุดและ client ต้องต่อใหม่เอง (ส่วนแผน Pro ขยายได้ถึง 800 วินาที)
  2. **Connection ถูก Pin กับแต่ละ Instance:** หาก iPad (Host) และมือถือผู้ชม 30 เครื่องถูกกระจายไปคนละ function instance ตัวแปรใน RAM จะมองไม่เห็นกัน ต้องต่อบริการ pub/sub ภายนอกอย่าง Upstash Redis เพิ่มอยู่ดี

**สรุป:** ใช้ **Vercel** สำหรับโฮสต์หน้าเว็บ Next.js/React (ได้ HTTPS ฟรีทันที!) แล้วแยกช่องทาง Real-time Sync ไปใช้บริการเฉพาะทางด้านล่างจะเร็วกว่า เสถียรกว่า และดูแลง่ายกว่ามาก

### 6.2 ตารางเปรียบเทียบแพลตฟอร์ม Real-time Sync (อ้างอิงเอกสารและแผนฟรีทางการ)

| แพลตฟอร์ม | โควตาแผนฟรี (Primary Source) | จุดเด่นสำหรับเกมซอมบี้ QR โหวต | ข้อจำกัด / ข้อควรระวัง | แหล่งอ้างอิง |
| :--- | :--- | :--- | :--- | :--- |
| **Supabase Realtime** (Broadcast & Presence) | **200** peak concurrent connections<br>**100** msg/sec (Presence 20 msg/sec)<br>**256 KB** broadcast payload<br>**2,000,000** messages/เดือน | ไม่ต้องเขียนเซิร์ฟเวอร์เลย เรียกจาก Next.js/React ผ่าน JS SDK ตรง ๆ, เชื่อมผ่าน HTTPS/WSS พอร์ต 443 ทะลุ Wi-Fi มหาวิทยาลัยได้ดี, 200 เครื่องเหลือเฟือสำหรับห้องเรียน/โรงละครเล็ก | **การนับข้อความแบบ Fan-out:** ส่ง 1 ข้อความถึง 40 เครื่อง = นับ 41 ข้อความ! จึงห้าม broadcast state ที่ 60 FPS (ให้มือถือส่งเฉพาะเหตุการณ์ "โหวต" และ iPad ส่ง state สั้น ๆ เฉพาะตอนเปลี่ยนรอบหรือทุก 500ms); เป็น client-to-client broadcast ไม่มี server-side anti-cheat ในตัว | [Limits](https://supabase.com/docs/guides/realtime/limits), [Broadcast](https://supabase.com/docs/guides/realtime/broadcast), [Pricing](https://supabase.com/pricing) |
| **Cloudflare Workers + Durable Objects (`PartyServer` / `cloudflare/partykit`)** | แผน **Workers Free** รองรับ **SQLite-backed Durable Objects** แล้ว:<br>**100,000** requests/วัน<br>**13,000** GB-s/วัน<br>รองรับ **WebSocket Hibernation** (ไม่คิด GB-s ตอน idle) | PartyKit ถูก Cloudflare ซื้อกิจการและพัฒนาต่อเป็น [`PartyServer`](https://github.com/cloudflare/partykit) (1 ห้อง = 1 Durable Object) **มี Authoritative Server State จริง** นับคะแนนโหวตฝั่งเซิร์ฟเวอร์ กันกดโหวตซ้ำ/โกงได้, auto-reconnect ด้วย `partysocket`, ขยายสู่เวทีจริงได้ดีมาก | ต้อง deploy Worker แยกเพิ่ม 1 ตัวผ่าน `wrangler` (แยกจาก Vercel frontend เล็กน้อย) และแผนฟรีรองรับเฉพาะ SQLite-backed DO (ถ้าเกินโควตารายวันจะคืน error ทันที; แผน Paid เริ่มต้น $5/เดือน) | [DO Pricing](https://developers.cloudflare.com/durable-objects/platform/pricing), [DO WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets), [PartyKit Repo](https://github.com/cloudflare/partykit) |
| **Firebase Realtime Database (Spark Plan)** | **100** simultaneous connections<br>**1 GB** stored<br>**10 GB/เดือน** downloaded | SDK ใช้งานง่ายมาก มี persistence เก็บผลโหวต/สถานะห้องใน JSON tree ได้ทันที | เพดาน **100 เครื่องพร้อมกัน** แคบกว่า Supabase หากมีผู้ชมทั้งหอประชุมอาจเต็ม; เกินโควตาจะถูกบล็อกจนกว่าจะขึ้นรอบบิลหรืออัปเกรด Blaze | [Firebase RTDB Limits](https://firebase.google.com/docs/database/usage/limits) |
| **Ably (Free Package)** | **500** MAUs/เดือน<br>**500** concurrent connections<br>**50** msg/sec ต่อ connection/channel (ไม่ต้องใช้บัตรเครดิต) | รองรับคนดูพร้อมกันสูงสุดถึง **500 เครื่อง** ในแผนฟรี เหมาะถ้าทดลองในหอประชุมใหญ่ | คิดเพดานจาก MAU (500 คน/เดือน) และอัตรา 50 msg/sec ต่อ channel ต้องคุมจังหวะส่งไม่ให้ผู้ชมโหวตชน rate limit พร้อมกัน | [Ably Pricing](https://ably.com/pricing) |
| **Pusher Channels (Sandbox Free)** | **100** concurrent connections<br>**200,000** messages/วัน (นับแบบ fan-out) | เสถียรและตั้งค่าง่าย | เพดาน 100 เครื่อง และปกติต้องยิง event ผ่าน backend API (เพิ่มจำนวน invocation บน Vercel) เว้นแต่เปิด client events | [Pusher Pricing](https://pusher.com/channels/pricing) |
| **PeerJS / WebRTC DataChannel** | ฟรีเฉพาะ signaling + public STUN (`stun.l.google.com:19302`) | ไม่เสียค่า relay server หากเชื่อม P2P ตรงสำเร็จ | **ไม่แนะนำสำหรับ Wi-Fi มหาวิทยาลัย:** Symmetric NAT และ firewall ที่บล็อก UDP ทำให้ STUN ล้มเหลว ต้องเช่า/ตั้ง **TURN server** (รองรับ `turns:` TCP พอร์ต 443) เอง, Safari มี ICE timeout เข้มงวด, และให้ iPad เครื่องเดียวถือ 30+ peer connections เสี่ยงหลุดง่าย ([MDN WebRTC Connectivity](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity)) | [MDN WebRTC](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity), [Trickle ICE Tester](https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/) |

#### คำแนะนำการเลือกสำหรับ Mode 1
* **ต้องการต้นแบบเร็วที่สุด (1–2 วัน, Zero Backend):** ใช้ **Supabase Realtime Broadcast** — ออกแบบให้ iPad Host เป็นผู้ตัดสินเกม สร้างรหัสห้องสั้น ๆ + QR Code (`https://your-app.vercel.app/vote/ABCD`) มือถือผู้ชมสแกนแล้วกดปุ่มโหวตส่ง event เล็ก ๆ (เช่น `{ type: 'vote', choice: 'left', voterId }`) ให้ iPad นับและแสดงผลสด
* **ต้องการระบบห้องโหวตที่แข็งแรงพร้อมต่อยอดขึ้นเวทีจริง (Server-authoritative):** ใช้ **Cloudflare Workers + Durable Objects (`PartyServer`)** บนแผนฟรี — จัดการห้องโหวต, จับเวลา, นับคะแนน, และ broadcast ผลให้ทั้ง iPad และมือถือผู้ชมแบบไม่หลุด

### 6.3 เปรียบเทียบเอนจินเรนเดอร์เกม 2 มิติ: Canvas 2D vs Phaser 3 บน iPad Safari

* **Canvas 2D (Vanilla / React Canvas loop):**
  * **ข้อดี:** ขนาด bundle เพิ่ม **0 KB**, ไม่เปิด WebGL context เพิ่ม (ลดความเสี่ยงชนโควตา WebGL ของ Safari ในแอปที่มี 5 โหมด), ควบคุม layout และปุ่มสัมผัส iPad ร่วมกับ Tailwind/HTML overlay ได้ง่ายมาก
  * **เหมาะเมื่อ:** เกมซอมบี้เป็นแนว Interactive Theatre / Wave Survival / Choice-Driven ที่มีตัวละครซอมบี้, ฉาก, หลอด HP, เอฟเฟกต์โจมตี และแถบผลโหวตผู้ชมแบบชัดเจน
* **Phaser 3 ([`phaser.io`](https://phaser.io/)):**
  * **ข้อดี:** มีระบบ Sprite Animation, Arcade Physics, Scene Manager และ unified touch `pointers` ครบชุด
  * **ข้อควรระวังบน iPad Safari:** Bundle เต็มมีขนาดราว ~1.2 MB uncompressed (~300+ KB gzipped), `Phaser.AUTO` จะเปิด WebGL context เพิ่มอีก 1 ตัว (ต้อง `game.destroy(true)` ทุกครั้งที่ออกจากโหมด), ต้องจำกัด Retina DPR เพื่อไม่ให้เฟรมเรตตก, ตั้ง `autoMobileTextures: true` และ `autoRound: true`, และบังคับ CSS `touch-action: none; user-select: none;` เพื่อกัน Safari แย่ง gesture ซูม/ปัดย้อนกลับ
* **ข้อสรุป:** สำหรับต้นแบบ 5 โหมดในเว็บเดียว **เริ่มด้วย Canvas 2D** จะเบาและคุม WebGL lifecycle ง่ายกว่ามาก เปลี่ยนเป็น Phaser 3 เฉพาะเมื่อต้องการระบบฟิสิกส์/แผนที่/สไปรต์ซับซ้อนจริง ๆ

---

## 7. ข้อควรระวังเชิงปฏิบัติ Mode 2 และ Mode 3

### 7.1 Mode 2: พลังพิเศษจากการเคลื่อนไหว (Motion Superpowers)

* **หลีกเลี่ยง `ctx.shadowBlur` บน Canvas 2D ของ Safari:** ตาม [MDN Optimizing Canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas) `shadowBlur` บังคับให้เบราว์เซอร์ทำ pixel-filtering ใหม่ทุกชิ้นที่วาด หากใส่ให้ลูกพลังหรืออนุภาค 100+ ชิ้นต่อเฟรม เฟรมเรตบน iPad Safari จะร่วงหนักมาก
* **เทคนิคเรืองแสงที่ลื่นบน iPad:**
  1. สร้าง **Offscreen Glow Sprite** (เช่น canvas ขนาด 64×64 วาด `createRadialGradient` วงกลมแสงฟุ้ง) **ครั้งเดียวตอนเริ่มโหมด** แล้วใช้วิธี `ctx.drawImage(glowSprite, x | 0, y | 0)` แทนการวาดเงาสด
  2. ใช้ `ctx.globalCompositeOperation = 'lighter'` เฉพาะตอนวาดชั้นอนุภาคแสง/สายฟ้า (แล้วรีเซ็ตกลับ `'source-over'` ทันที) และใช้พิกัดจำนวนเต็ม (`Math.round()` หรือ bitwise `| 0`) เพื่อลดงาน sub-pixel anti-aliasing ([MDN Optimizing Canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas))
  3. **แยกอัตราเฟรม AI ออกจากอัตราเฟรมภาพ:** รัน `HandLandmarker` ที่ 15–30 FPS บนความละเอียดกล้องที่ลดลง (เช่น `640×480` หรือ `640×360`) แล้วทำ **Interpolation / Spring Smoothing** ตำแหน่งมือที่ 60 FPS เพื่อให้เส้นแสงและลูกพลังงานลื่นตาแม้ AI รันแค่ 20 FPS
  4. **Adaptive Quality Guard:** นับ frame time หากเกิน ~40ms ต่อเนื่อง ให้ลดจำนวน particle สูงสุดอัตโนมัติ (เช่น จาก 180 เหลือ 80) หรือลด `numHands` จาก 2 เหลือ 1

### 7.2 Mode 3: สภาพแวดล้อมตอบสนองต่อเสียง (Voice Interactive Environment)

* **สิ่งที่ Web Audio API `AnalyserNode` ให้มาในตัว (Native):**
  * **Waveform (`getFloatTimeDomainData`):** นำมาคำนวณ **ความดัง RMS** ($\sqrt{\frac{1}{N}\sum x_i^2}$) ได้ตรง ๆ ภายในไม่กี่บรรทัด สำหรับแยก "กระซิบ vs พูดปกติ vs ตะโกน"
  * **FFT Spectrum (`getByteFrequencyData`):** แบ่งย่านความถี่ ทุ้ม (Bass) / กลาง (Mid) / แหลม (Treble) และคำนวณ Spectral Centroid (ความสว่าง/แหลมของโทนเสียง)
* **สิ่งที่ต้องเขียนอัลกอริทึม JS เพิ่มเอง (ไม่อยู่ใน `AnalyserNode`):**
  * **การจับระดับเสียงร้องสูง–ต่ำจริง (Pitch / $f_0$ Detection):** การหาจุดสูงสุดของ FFT bin ตรง ๆ มักเพี้ยนไปจับ harmonic (octave error) และความละเอียดย่านเสียงทุ้มต่ำเกินไป ควรใช้อัลกอริทึมเชิงเวลา (Time-domain) เช่น **Autocorrelation** หรือ **YIN Algorithm** ([de Cheveigné & Kawahara, 2002, *JASA*, DOI: 10.1121/1.1458024](https://doi.org/10.1121/1.1458024)) บนบัฟเฟอร์ `Float32Array` จาก `getFloatTimeDomainData()` (ขนาด `fftSize = 2048` ที่ 48 kHz ≈ 42.6 ms ครอบคลุมช่วงเสียงพูดและร้องของมนุษย์ ~80–1,000 Hz ได้ดี) ร่วมกับเกณฑ์ RMS gate + clarity threshold เพื่อไม่ให้ค่า pitch กระโดดมั่วตอนห้องเงียบ
  * **การจับเสียงปรบมือ (Adaptive Clap / Onset Detection) ในห้องซ้อมที่มีเสียงรบกวน:** การตั้ง threshold ความดังคงที่มักล้มเหลวเมื่อมีเสียงเพื่อนคุยหรือเสียงแอร์ ควรใช้:
    1. **Adaptive Noise Floor:** เก็บค่าเฉลี่ยเคลื่อนที่ (EMA) ของเสียงพื้นหลัง แล้วตรวจจับเฉพาะเมื่อพลังงานพุ่งสูงกว่าพื้นหลังเกินอัตราส่วนที่กำหนด (เช่น > 3–4× ของ baseline)
    2. **High-Frequency Transient Check:** เสียงปรบมือมีลักษณะพุ่งสั้นฉับพลัน (< 50 ms) และมีพลังงานย่านความถี่สูง (> 1–2 kHz) สูงกว่าเสียงพูดปกติ
    3. **Cooldown / Debounce (200–350 ms):** ป้องกันเสียงสะท้อนในห้องซ้อมทริกเกอร์ซ้ำ 2 ครั้งจากการปรบมือครั้งเดียว
    4. **ปุ่ม "Calibrate เสียงห้อง (2 วินาที)"** บนหน้าจอ เพื่อให้นักศึกษาการแสดงกดวัดเสียงรบกวนของห้องจริงได้เองทันที

---

## 8. iPad Early Device-Test Checklist

ก่อนเขียนโค้ดครบทั้ง 5 โหมด ควรสร้างหน้า **Diagnostic Prototype เล็ก ๆ** บน HTTPS (เช่น Vercel Preview) แล้วนำไปทดสอบบน **iPad เครื่องจริงที่จะใช้สาธิต** ตามรายการนี้:

### ขั้นที่ 1: บันทึกสเปกและตรวจความสามารถพื้นฐานของ iPad เป้าหมาย
- [ ] จด **รุ่น iPad** (เช่น iPad Gen 9 / Air M1 / Pro M2), **RAM**, และ **เวอร์ชัน iPadOS / Safari**
- [ ] เปิดเว็บผ่าน **HTTPS** (ไม่ใช่ `http://192.168.x.x`) แล้วตรวจค่าในหน้า diagnostic:
  - `navigator.mediaDevices?.getUserMedia` พร้อมใช้งาน
  - WebGL2 context สร้างสำเร็จ (`canvas.getContext('webgl2') !== null`)
  - `typeof AnalyserNode.prototype.getFloatTimeDomainData === 'function'` (ยืนยัน iPadOS 14.5+)
  - `'audioSession' in navigator` (ยืนยัน Safari 16.4+)
  - `typeof OffscreenCanvas !== 'undefined'`

### ขั้นที่ 2: ทดสอบกล้อง ไมโครโฟน และ Lifecycle
- [ ] เปิดกล้องหน้า (`facingMode: 'user'`) บน `<video autoplay playsinline muted>` — ยืนยันว่าเล่นในกรอบเว็บได้ **ไม่เด้งเต็มจอ**
- [ ] สลับกล้องหน้า ↔ กล้องหลัง — ยืนยันว่าสั่ง `track.stop()` ก่อนแล้วสลับได้ไม่ค้าง
- [ ] ทดสอบกด **Don't Allow** แล้วดูว่าหน้าจอแสดงคำแนะนำการเปิดสิทธิ์ใหม่ชัดเจน (ไม่ค้างหน้าขาว)
- [ ] ออกจากโหมดกล้อง/ไมค์ — ยืนยันว่า **จุดไฟสีเขียว/ส้มบนแถบสถานะ iPadOS ดับลงทันที**
- [ ] ทดสอบ Mode 3 ขณะเปิด **โหมดเงียบ (Silent Mode)** ของ iPad และขณะเชื่อมต่อลำโพง/หูฟัง — ยืนยันว่าเสียงไมค์เข้า `AnalyserNode` ปกติ, ไม่มีเสียงหอน, และเสียงเอฟเฟกต์ (ถ้ามี) ทำงานถูกต้องหลังตั้ง `navigator.audioSession.type`

### ขั้นที่ 3: วัด FPS และเสถียรภาพ MediaPipe (สำคัญที่สุด!)
- [ ] **Mode 2 (`HandLandmarker`):** วัด FPS ที่ความละเอียดกล้อง 640×480 สำหรับ 1 มือ vs 2 มือ (`GPU` vs `CPU` delegate) — เป้าหมายต้นแบบควรได้ ≥ 20 FPS
- [ ] **Mode 4 (`ImageSegmenter`):** ทดสอบ `selfie_segmenter_landscape.tflite` + `outputConfidenceMasks: true` บน `GPU` delegate:
  - ตรวจว่าขอบภาพ/mask ไม่กลับหัว ไม่สลับสี และไม่เกิด artifact แบบ `#6142`
  - เปิดทิ้งไว้ **5–10 นาทีต่อเนื่อง** (พร้อม `mask.close()` และ Ring Buffer 45 เฟรม @ 480×270) เพื่อตรวจว่า Safari ไม่ค้างและไม่รีโหลดแท็บเอง (ป้องกัน `#6193`)
- [ ] **Mode 5 (`PoseLandmarker` Lite vs `HolisticLandmarker`):**
  - วัด FPS ของ `PoseLandmarker` Lite (~5.5 MB) + 2D Puppet บน Canvas 2D
  - (ถ้าจะทำ 3D) วัด FPS และความร้อนเมื่อรัน `PoseLandmarker` Lite คู่กับ Three.js + `@pixiv/three-vrm` 1 ตัว (texture ≤ 1024px, DPR ≤ 1.5) นาน 3–5 นาที

### ขั้นที่ 4: ทดสอบการสลับโหมดและการพับหน้าจอ (WebKit Stress Test)
- [ ] สลับเข้า–ออกระหว่างโหมดกล้องทั้ง 3 โหมด (Mode 2 → 4 → 5 → 2) ซ้ำ **10 รอบติดกัน** — ยืนยันว่าไม่เกิด `WebGL: context lost` หรือแท็บแครช
- [ ] ขณะรัน MediaPipe ให้ **กดล็อกหน้าจอ iPad หรือสลับไปแอปอื่น 10 วินาที แล้วกลับมาที่ Safari** — ยืนยันว่าแอปจับ `visibilitychange` / `webglcontextlost` และกลับมาทำงานต่อได้โดยไม่ต้องรีเฟรชทั้งหน้า (ทดสอบการรับมือ `#5122`)

### ขั้นที่ 5: ทดสอบ Mode 1 บนเครือข่ายจริง (Wi-Fi มหาวิทยาลัย)
- [ ] เปิด iPad เป็นหน้า Host แสดง QR Code บน **Wi-Fi มหาวิทยาลัย** (และลองเทียบกับ Hotspot มือถือ)
- [ ] ให้เพื่อน **5–10 เครื่อง** สแกน QR ด้วยทั้ง iOS Safari และ Android Chrome กดโหวตรัว ๆ พร้อมกันเป็นเวลา **10 นาที**
- [ ] ตรวจความหน่วง (latency < 500ms), ตรวจว่าไม่หลุดเชื่อมต่อกลางคัน, และตรวจยอดข้อความ/connection ในแดชบอร์ดของ Supabase (หรือ Cloudflare) เพื่อคำนวณโควตาเมื่อมีคนดู 30–100 คน

---

## รวมแหล่งอ้างอิงปฐมภูมิ (Primary Sources Index)

* **W3C Specifications:** [Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/) · [Web Audio API](https://www.w3.org/TR/webaudio/)
* **WebKit / Apple Safari Release Notes:** [Safari 15 (WebGL 2)](https://webkit.org/blog/12029/new-webkit-features-in-safari-15/) · [Safari 16.4 (OffscreenCanvas 2D, WASM SIMD, AudioSession)](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/) · [Safari 17.0 (OffscreenCanvas WebGL, USB Cameras)](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/) · [WebKit Blog](https://webkit.org/blog/)
* **MDN Web Docs:** [`getUserMedia`](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) · [`facingMode`](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/facingMode) · [`MediaStreamTrack.stop()`](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/stop) · [`OverconstrainedError`](https://developer.mozilla.org/en-US/docs/Web/API/OverconstrainedError) · [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) · [`AudioContext.resume()`](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/resume) · [`AnalyserNode`](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode) · [`getFloatTimeDomainData()`](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/getFloatTimeDomainData) · [`getByteFrequencyData()`](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/getByteFrequencyData) · [Optimizing Canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas) · [`globalCompositeOperation`](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation) · [`OffscreenCanvas`](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas) · [`WebGLContextEvent`](https://developer.mozilla.org/en-US/docs/Web/API/WebGLContextEvent) · [WebRTC Connectivity](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity)
* **Google AI Edge / MediaPipe:** [Hand Landmarker Web](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js) · [Image Segmenter Web](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter/web_js) · [Pose Landmarker Web](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js) · [Face Landmarker Web](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js) · [Holistic Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/holistic_landmarker) · [GitHub `google-ai-edge/mediapipe`](https://github.com/google-ai-edge/mediapipe) · Issues [`#6142`](https://github.com/google-ai-edge/mediapipe/issues/6142), [`#5122`](https://github.com/google-ai-edge/mediapipe/issues/5122), [`#6193`](https://github.com/google-ai-edge/mediapipe/issues/6193), [`#4835`](https://github.com/google-ai-edge/mediapipe/issues/4835)
* **Avatar & 2D Game Libraries:** [`@pixiv/three-vrm`](https://github.com/pixiv/three-vrm) · [`yeemachine/kalidokit`](https://github.com/yeemachine/kalidokit) · [Phaser](https://phaser.io/)
* **Real-time Sync & Hosting:** [Vercel WebSockets Docs](https://vercel.com/docs/functions/websockets) · [Supabase Realtime Limits](https://supabase.com/docs/guides/realtime/limits) · [Supabase Realtime Broadcast](https://supabase.com/docs/guides/realtime/broadcast) · [Supabase Pricing](https://supabase.com/pricing) · [Cloudflare Durable Objects Pricing](https://developers.cloudflare.com/durable-objects/platform/pricing) · [Cloudflare Durable Objects WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets) · [`cloudflare/partykit` (PartyServer)](https://github.com/cloudflare/partykit) · [Firebase RTDB Limits](https://firebase.google.com/docs/database/usage/limits) · [Ably Pricing](https://ably.com/pricing) · [Pusher Channels Pricing](https://pusher.com/channels/pricing) · [W3C/WebRTC Trickle ICE Tester](https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/)
* **Signal Processing Reference:** Alain de Cheveigné & Hideki Kawahara (2002), *"YIN, a fundamental frequency estimator for speech and music"*, JASA, [DOI: 10.1121/1.1458024](https://doi.org/10.1121/1.1458024)
