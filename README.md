# ฟ้าละเอียด · Thai Weather HD

**พยากรณ์อากาศความละเอียด 2 กม. สำหรับประเทศไทยและประเทศเขตร้อน** — โอเพนซอร์ส
ทั้ง backend (ลดย่อส่วนโมเดลโลก), web app และ design system

> *High-resolution (2 km) weather forecasts for Thailand, downscaled from ~22 km
> global models with tropical physics. Open source: backend, web app and design
> system. [English summary below](#english).*

![compare](docs/img/compare.png)

## ปัญหา

ระบบพยากรณ์ที่ใช้ในประเทศไทยพึ่งพาโมเดลระดับโลก (GFS, ECMWF ฯลฯ) ซึ่งมีระยะกริด
ราว **22 กม.** — หนึ่งช่องกริดกว้าง ~500 ตร.กม. ใหญ่กว่าเมืองและใหญ่กว่าพายุฝนฟ้าคะนอง
เขตร้อนส่วนใหญ่ ผลคือ

- ฝนพาความร้อน (เซลล์กว้าง 5–20 กม.) ถูกเกลี่ยเป็น “ฝนเล็กน้อยทั้งจังหวัด”
- ภูเขาถูกทำให้เตี้ยลง อุณหภูมิบนดอยคลาดเคลื่อนเกิน 5 °C
- ฝนภูเขาด้านรับลมมรสุมและเงาฝนหายไป
- จังหวัดชายฝั่งถูกผสมกับทะเล ลมบก–ลมทะเลผิดตำแหน่ง
- ไม่มีเกาะความร้อนเมือง (กรุงเทพฯ กลางคืนอุ่นกว่า 2–4 °C) → ประเมินดัชนีความร้อนต่ำไป

## สิ่งที่ระบบนี้ทำ

| | |
|---|---|
| **Downscaling 22 → 2.2 กม.** | กริด 751×421 (≈316,000 จุด) ครอบคลุม 5.5–20.5°N, 97.3–105.7°E |
| **ฟิสิกส์เขตร้อน** | lapse rate ตามภูมิประเทศจริง · อากาศเย็นสะสมในแอ่ง · ความต่างบก/ทะเล · เกาะความร้อนเมือง · ลมตามภูมิประเทศ · ฝนภูเขา · ลมบก-ลมทะเล |
| **Ensemble ฝนพาความร้อน** | 8 สมาชิก → โอกาสฝน, โอกาสฝนหนัก, พายุฝนฟ้าคะนอง, **ร้อยละของพื้นที่ฝนตก** |
| **รายจังหวัด 77 จังหวัด** | สรุปรายวัน + ข้อความพยากรณ์อัตโนมัติแบบกรมอุตุฯ |
| **การเตือนภัย** | ดัชนีความร้อน (กรมอนามัย) · ฝน/อุณหภูมิ (กรมอุตุฯ) · ลม (โบฟอร์ต) |
| **แก้ไขด้วยสถานี** | `POST /api/v1/observations` → residual analysis ตามระยะทาง/ความสูง |
| **เปรียบเทียบได้ทุกจุด** | โหมดเลื่อนเทียบ 22 กม. ↔ 2 กม. และกราฟ “ทำไมต่างจากโมเดล” |
| **Design system** | DTCG tokens → CSS / TypeScript / เกณฑ์ที่ backend ใช้ร่วม |
| **SEO & แชร์ได้** | หน้าจังหวัดแยก URL (`/provinces/chiang-mai`) render ฝั่ง server พร้อม title/description เป็นข้อความพยากรณ์, sitemap.xml, ลิงก์จุดบนแผนที่ `/map?lat=..&lon=..` (ลิงก์เก่า `/?lat=..&lon=..` เปลี่ยนทางให้เอง) |

## เริ่มใช้งาน

### VPS จริง (SSL + Portainer + Nginx Proxy Manager)

ดู [deploy/README.md](deploy/README.md) — `sudo bash deploy/setup-vps.sh` แล้วตั้งค่าโดเมนในหน้าเว็บของ Nginx Proxy Manager

### Docker ในเครื่อง (ง่ายที่สุด)

```bash
docker compose up --build          # โหมดสาธิต ทำงานได้แบบออฟไลน์
THWX_SOURCE=open-meteo docker compose up --build   # ข้อมูลโมเดลจริง
```

Web: <http://localhost:3000> · API schema: <http://localhost:8000/api/v1/openapi.json>

### พัฒนาในเครื่อง

```bash
# backend (Rust 1.90.0 + Python ≥ 3.11)
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
THWX_PYTHON="$PWD/.venv/bin/python" cargo +1.90.0 run --locked --manifest-path rust-api/Cargo.toml

# frontend – Next.js (Node ≥ 20)
cd frontend
npm install
npm run dev                            # http://localhost:3000 (rewrite /api → THWX_API_URL, ค่าเริ่มต้น :8000)
```

รอบพยากรณ์แรกใช้เวลา ~30 วินาที (คำนวณ 48 ชม. × 316k จุด × 8 สมาชิก)

### การตั้งค่า (environment variables)

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `THWX_SOURCE` | `demo` | `demo` (จำลอง, ออฟไลน์) หรือ `open-meteo` |
| `THWX_OPENMETEO_MODEL` | `gfs_seamless` | เช่น `ecmwf_ifs025`, `icon_seamless` |
| `THWX_OPENMETEO_SPACING` | `0.25` | ระยะกริดที่ดึงจากโมเดล (องศา) |
| `THWX_OPENMETEO_API_KEY` | – | ใช้ customer API ของ Open-Meteo (สำหรับเชิงพาณิชย์) |
| `THWX_HORIZON_HOURS` | `48` | ช่วงพยากรณ์ |
| `THWX_ENSEMBLE_MEMBERS` | `8` | จำนวนสมาชิก ensemble ฝน |
| `THWX_REFRESH_MINUTES` | `360` | รอบการอัปเดต (ทุก 6 ชม. ให้อยู่ในโควตาฟรีของ Open-Meteo) |
| `THWX_OPENMETEO_CALLS_PER_MINUTE` | `400` | เว้นจังหวะการดึงให้ไม่เกิน 600 calls/นาทีของ free tier (ปิดอัตโนมัติเมื่อมี API key) |
| `THWX_DATA_DIR` | `var` | ที่เก็บผลพยากรณ์ |
| `THWX_ADMIN_TOKEN` | – | Bearer token สำหรับ `POST` endpoints |
| `THWX_FALLBACK_TO_DEMO` | `true` | ใช้ข้อมูลสาธิตเมื่อแหล่งข้อมูลจริงล่ม (แสดงป้ายชัดเจน) — production แนะนำ `false` |

ฝั่งเว็บ (Next.js, `frontend/.env.local`):

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `THWX_API_URL` | `http://127.0.0.1:8000` | ที่อยู่ backend (ใช้ทั้งตอน build และ run) |
| `SITE_URL` | `http://localhost:3000` | URL จริงของเว็บ สำหรับ canonical / sitemap / Open Graph |

> **หมายเหตุ Open-Meteo free tier:** กริด 0.25° มี ~2,100 จุด ต่อการดึง 1 ครั้ง
> รอบละ 3 ชม. ≈ 17,000 calls/วัน ซึ่งเกินโควต้าฟรี (10,000/วัน) — ใช้
> `THWX_REFRESH_MINUTES=360` หรือ API key

## โครงสร้างโปรเจค

```
backend/         Rust HTTP API + private Python/NumPy/SciPy numerical worker
  app/sources/     Open-Meteo, demo
  app/downscale/   physics.py, precip.py (ensemble), observations.py, pipeline.py
  app/products/    สถิติรายจังหวัด, การเตือนภัย
  app/data/        DEM 2 กม., ขอบเขตจังหวัด, weather_scales.json (generated)
  scripts/         build_static.py — สร้างข้อมูลภูมิประเทศ/ขอบเขตใหม่
frontend/        Next.js 15 (App Router) + TypeScript + MapLibre — หน้าแผนที่ทำงานฝั่ง client, หน้าจังหวัด/เตือนภัย render ฝั่ง server เพื่อ SEO
design-system/   tokens/*.json (DTCG) → dist/ (CSS, TS, JSON)
infra/wrf/       namelist WRF 3 กม. (ทางเลือก physics เต็มรูปแบบ)
docs/            เอกสารเทคนิค
```

## เอกสาร

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — สถาปัตยกรรมระบบและการไหลของข้อมูล
- [docs/DOWNSCALING.md](docs/DOWNSCALING.md) — วิธีการทางวิทยาศาสตร์และข้อจำกัด
- [docs/VERIFICATION.md](docs/VERIFICATION.md) — การตรวจสอบความแม่นยำเทียบข้อมูลสถานีจริง
- [docs/NOWCAST.md](docs/NOWCAST.md) — เรดาร์เตือนฝนระยะสั้น (0–60 นาที) และพายุหมุนเขตร้อน: แหล่งข้อมูล วิธีการ ข้อจำกัด
- [docs/API.md](docs/API.md) — REST API
- [docs/DESIGN.md](docs/DESIGN.md) — design system และหลักการ UX
- [deploy/README.md](deploy/README.md) — **deploy บน VPS**: Docker + Portainer + Nginx Proxy Manager (SSL) ใน compose เดียว
- [HANDOFF.md](HANDOFF.md) — สถานะงาน วิธี deploy กฎ และสิ่งที่ต้องทำต่อ
- [CONTRIBUTING.md](CONTRIBUTING.md) — วิธีร่วมพัฒนา

## ⚠️ ข้อจำกัดความรับผิดชอบ

ระบบนี้เป็นเครื่องมือวิจัย/ประกอบการตัดสินใจ **ไม่ใช่ประกาศเตือนภัยทางการ** —
ติดตามประกาศจาก [กรมอุตุนิยมวิทยา](https://www.tmd.go.th) และหน่วยงานที่เกี่ยวข้องเสมอ
โหมดสาธิต (`demo`) ใช้ข้อมูลจำลอง ไม่ใช่การพยากรณ์จริง และแสดงป้ายกำกับไว้ทุกหน้า

---

## English

**Thai Weather HD** turns ~22 km global-model output into a 2.2 km forecast for
Thailand in about 30 seconds on one CPU, using tropical-specific physics:
terrain lapse rates, basin cold-air pools, land–sea contrast, urban heat
islands, terrain-modified wind, upslope orographic rain, sea/land-breeze
convergence and a stochastic convective-rain ensemble that yields chance of
rain and **% of area with rain** per province. A Next.js + MapLibre web app (server-rendered, SEO-friendly province pages such as `/provinces/chiang-mai`) shows
it with a swipe comparison against the raw model, point forecasts that explain
*why* each value differs, province summaries with auto-generated TMD-style
text, and alerts based on Thai Department of Health and TMD thresholds.

Quick start: `docker compose up --build`, then open http://localhost:3000 (web) – the API is on :8000.
See the docs above (mostly bilingual) and [CONTRIBUTING.md](CONTRIBUTING.md).

## License & data attribution

Code: [MIT](LICENSE). Data used at run/build time keeps its own terms:

- Forecast data: [Open-Meteo](https://open-meteo.com) (CC BY 4.0) and the underlying NOAA / ECMWF / DWD models
- Terrain: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (SRTM, GMTED2010, ETOPO1 — see their attribution requirements)
- Boundaries: [Natural Earth](https://www.naturalearthdata.com) (public domain)

The VPS web container runs the Next.js standalone server on Bun 1.4.2. Elysia 1.4.30 serves
web-owned machine text, RSS and `/api/healthz`. Rust/Axum serves `/api/v1`, with a private Python
worker retaining the forecast science. Builds use a pinned Node stage; the runtime user owns
the Next cache directory. See [the API runtime notes](backend/rust-api/README.md).
