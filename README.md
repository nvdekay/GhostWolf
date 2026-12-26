<div align="center">

<img src="public/favicon.svg" alt="Ghostwolf" width="88" height="88" />

# Ghostwolf

**Ma Sói ngay trên trình duyệt — chơi cùng phòng hoặc từ xa, không cần cài đặt.**

[![Production](https://img.shields.io/badge/play-ghostwolf.khanhnvd.click-7c3aed?style=flat-square)](https://ghostwolf.khanhnvd.click)
![React](https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%7C%20Realtime-3ecf8e?style=flat-square&logo=supabase&logoColor=white)
![Vercel](https://img.shields.io/badge/deploy-Vercel-000000?style=flat-square&logo=vercel&logoColor=white)

[Chơi ngay](https://ghostwolf.khanhnvd.click) · [Luật game](docs/ruleset.md) ·
[Hướng dẫn chơi từ xa](docs/remote-play.md) · [Vận hành production](docs/production-hardening.md)

</div>

---

## Mục lục

- [Giới thiệu](#giới-thiệu)
- [Tính năng](#tính-năng)
- [Trạng thái phát hành](#trạng-thái-phát-hành)
- [Kiến trúc](#kiến-trúc)
- [Chạy local](#chạy-local)
- [Kiểm thử](#kiểm-thử)
- [Triển khai](#triển-khai)
- [Tài liệu](#tài-liệu)

## Giới thiệu

Ghostwolf là web app hỗ trợ quản trò và người chơi Ma Sói ở hai chế độ:

| Chế độ              | Dành cho                                           | Cách chơi                                                                                      |
| ------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Chơi cùng phòng** | Nhóm ngồi cùng bàn hoặc cùng địa điểm              | Quản trò điều hành trên một máy; người chơi dùng điện thoại riêng hoặc chuyền máy để xem vai.  |
| **Chơi từ xa**      | Nhóm ở nhiều nơi khác nhau, mỗi người một thiết bị | Mỗi người tự ready, xem vai, chat chữ/voice, hành động ban đêm và bỏ phiếu trong phòng online. |

## Tính năng

- 🎭 **Bộ vai chuẩn và tùy chỉnh** — Dân làng, Ma sói, Tiên tri, Bảo vệ, Phù thủy, Thợ săn, Cupid,
  Thằng ngốc, Sói trắng, Kẻ chán đời, Người thổi sáo, Trưởng làng; phòng 4–30 người.
- 🌙 **Engine luật dùng chung** — thứ tự gọi đêm, hiệu ứng chờ, bỏ phiếu, hòa và điều kiện thắng
  được kiểm tra trên server theo [luật v2](docs/ruleset.md).
- 🤖 **Không cần quản trò** — server điều hành ván: chơi một mình với bot không cần đăng nhập, hoặc cả
  nhóm cùng chơi và bot lấp chỗ trống.
- 💬 **Chat chữ và voice** — voice WebRTC P2P, bật/tắt mic, kênh riêng của Bầy Sói đúng phase.
- 🔒 **Giữ bí mật vai** — người chơi chỉ đọc vai của chính mình; trạng thái bí mật nằm riêng phía
  server.
- 🔁 **Chịu được mất mạng** — refresh hoặc reconnect dựng lại phase, prompt, lựa chọn và lịch sử
  chat; deadline theo giờ server.
- 🛟 **Khôi phục quản trò** — đổi hoặc mất thiết bị vẫn lấy lại quyền quản trò bằng mã khôi phục.

## Trạng thái phát hành

> [!NOTE]
> Snapshot ngày **2026-11-07**. MVP kỹ thuật đã hoàn thành.

| Hạng mục  | Trạng thái                                                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------- |
| Phát hành | `main` là nguồn duy nhất; mỗi lần push, Vercel tự build và deploy production.                                         |
| Backend   | Supabase production đã áp dụng đủ 15 migration; `game-command` v3, `player-command` v2 và `voice-ice` đang active.    |
| Kiểm thử  | 74 unit, 63 integration và 18 E2E pass; production health và smoke test trực tiếp pass.                               |
| Hiệu năng | Route nặng lazy-load thành 9 chunk; entry giảm từ ~614 kB xuống 465 kB, budget tự động 500 kB.                        |
| Còn lại   | Kiểm tra bàn phím trên iOS/Android thật và closed beta 6–8, 12–16 người trên mạng hỗn hợp (không phải hạng mục code). |

## Kiến trúc

```mermaid
flowchart LR
  UI["React SPA<br/>(Vite, static dist/)"] -- "lệnh có thẩm quyền" --> GC["Edge Function<br/>game-command / player-command"]
  GC --> ENG["Game engine<br/>(TypeScript thuần)"]
  GC -- "RPC commit_game<br/>transaction + revision + idempotency" --> DB[("Supabase Postgres<br/>RLS")]
  DB -- "Realtime" --> UI
  UI -- "ICE config" --> VI["Edge Function<br/>voice-ice"]
  UI <-. "WebRTC audio P2P" .-> PEER["Trình duyệt<br/>người chơi khác"]
```

- **Frontend:** React 19, TypeScript và Vite, build thành static assets trong `dist/`; chỉ dùng
  anon/publishable key, không chứa service-role key.
- **Backend:** Supabase cung cấp Postgres, đăng nhập ẩn danh, RLS, Realtime và Edge Function chạy Deno.
- **Engine:** thuần TypeScript tại `supabase/functions/_shared/engine`, là nguồn luật dùng chung
  (import qua alias `@engine`).
- **Bí mật:** người chơi chỉ đọc assignment của chính mình sau khi quản trò gửi vai. Trạng thái bí
  mật nằm trong `game_secrets`; `games.public_state` chỉ chứa dữ liệu công khai.

| Thành phần              | Vị trí                                         |
| ----------------------- | ---------------------------------------------- |
| Màn hình và UI          | `src/features`, `src/components`, `src/app`    |
| API client và Realtime  | `src/services`, `src/realtime/roomStore.ts`    |
| Engine và Edge Function | `supabase/functions`                           |
| Schema, RPC và RLS      | `supabase/migrations`                          |
| Kiểm thử                | `tests/unit`, `tests/integration`, `tests/e2e` |

## Chạy local

### Yêu cầu

- Node.js 20.19+ (khuyến nghị 22+) và npm
- Docker, [Supabase CLI](https://supabase.com/docs/guides/cli) và [Deno](https://deno.com) 2.x

### Khởi động

**1. Cài dependency và bật Supabase local**

```bash
npm ci
npm run db:start
cp .env.example .env.local
supabase status
```

**2. Cấu hình môi trường** — điền anon key từ `supabase status` vào `.env.local`:

| Biến                     | Giá trị local                                                        |
| ------------------------ | -------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`      | `http://127.0.0.1:54321`                                             |
| `VITE_SUPABASE_ANON_KEY` | anon key từ `supabase status`                                        |
| `VITE_FUNCTIONS_URL`     | `http://127.0.0.1:54329` (bỏ trống để dùng `/functions/v1` mặc định) |

> [!WARNING]
> Không bao giờ đặt service-role key trong `.env*` của frontend; key này chỉ dùng trong Edge Function.

**3. Chạy hai terminal**

```bash
npm run functions:serve   # game-command + player-command + voice-ice tại http://127.0.0.1:54329
npm run dev               # frontend tại http://localhost:5173
```

### Mẹo

- **Nhiều người chơi trên một máy:** mỗi trình duyệt hoặc cửa sổ ẩn danh là một người chơi khác.
- **Thử trên điện thoại cùng Wi-Fi:** chạy `npm run dev -- --host` rồi mở `http://<IP-máy>:5173`;
  app tự ánh xạ backend local sang cùng hostname.
- **Voice:** dùng WebRTC audio P2P; Supabase chỉ lưu presence/signaling ngắn hạn, không ghi âm.
  Client lấy ICE config từ `voice-ice`; TURN key dài hạn chỉ nằm trong Supabase secrets và function
  đổi nó thành credential 6 giờ cho đúng user/session. Thiếu secret thì function trả STUN fallback.
- **Khôi phục quản trò:** khi tạo phòng, quản trò nên mở “Mã khôi phục” và lưu riêng mã này. Nếu
  đổi hoặc mất thiết bị, chọn “Khôi phục quản trò” ở trang chủ, nhập mã phòng cùng mã khôi phục;
  mã cũ bị vô hiệu và thiết bị mới nhận một mã mới.

### Các lệnh npm

| Lệnh                        | Mô tả                                              |
| --------------------------- | -------------------------------------------------- |
| `npm run dev`               | Chạy Vite dev server tại `http://localhost:5173`   |
| `npm run build`             | Type-check và build production vào `dist/`         |
| `npm run preview`           | Xem thử bản build                                  |
| `npm run typecheck`         | Kiểm tra kiểu TypeScript                           |
| `npm run lint`              | Chạy ESLint                                        |
| `npm run format`            | Định dạng code bằng Prettier                       |
| `npm test`                  | Chạy unit test (Vitest)                            |
| `npm run test:integration`  | Integration test: RLS, RPC, Realtime, vòng đời ván |
| `npm run test:e2e`          | E2E Playwright nhiều thiết bị (tự khởi động Vite)  |
| `npm run test:bundle`       | Kiểm tra budget bundle sau khi build               |
| `npm run db:start`          | Khởi động Supabase local (không kèm edge-runtime)  |
| `npm run db:reset`          | Reset database local và chạy lại migration         |
| `npm run functions:serve`   | Chạy các Edge Function local tại cổng `54329`      |
| `npm run health:production` | Kiểm tra sức khỏe production                       |

## Kiểm thử

### Kiểm tra tĩnh, unit và build

```bash
npm run typecheck
npm run lint
npm test
deno check supabase/functions/game-command/index.ts supabase/functions/player-command/index.ts supabase/functions/voice-ice/index.ts
npm run build
npm run test:bundle
```

### Integration và E2E

Cần `npm run db:start` và `npm run functions:serve` đang chạy:

```bash
npm run test:integration
npm run test:e2e
# Hoặc dùng trình duyệt đã cài: PW_CHANNEL=msedge npm run test:e2e
```

> [!CAUTION]
> Integration và E2E chỉ chạy với Supabase/site local. Nếu `SUPABASE_URL`, `FUNCTIONS_URL`,
> `VITE_SUPABASE_URL`, `VITE_FUNCTIONS_URL` hoặc `E2E_BASE_URL` trỏ ra ngoài
> `localhost`/`127.0.0.1`, test dừng ngay (`tests/local-guard.ts`) để không ghi dữ liệu giả vào DB
> thật. Cố ý chạy remote: thêm `ALLOW_REMOTE_TESTS=1`.

## Triển khai

| Thành phần | Nền tảng       | Ghi chú                                                                                                      |
| ---------- | -------------- | ------------------------------------------------------------------------------------------------------------ |
| Frontend   | Vercel (Hobby) | `ghostwolf.khanhnvd.click` (CNAME ở DNS Tenten trỏ về Vercel); header bảo mật và rewrite trong `vercel.json` |
| Backend    | Supabase Free  | Cấu hình hosted trong `[remotes.production]` của `supabase/config.toml`                                      |
| Quản trị   | `admin-hub`    | Console riêng, gọi các hàm `admin_*` bằng service-role key                                                   |

### Backend

Chạy khi đổi migration, Edge Function hoặc cấu hình auth:

```bash
supabase link --project-ref ztyefvgplgafhfukmkxh
supabase db push
supabase functions deploy game-command --use-api
supabase functions deploy player-command --use-api
supabase functions deploy voice-ice --use-api --no-verify-jwt
supabase config push --project-ref ztyefvgplgafhfukmkxh   # chạy không --yes trước để xem diff
```

Quản trò tự động tắt sẵn trên production. Bật (hoặc tắt khẩn cấp) trong SQL Editor; ván đang chơi vẫn
chạy tới hết:

```sql
update public.app_status set auto_host_enabled = true;
```

Production TURN dùng `CLOUDFLARE_TURN_KEY_ID` và `CLOUDFLARE_TURN_API_TOKEN` trong Supabase secrets.

> [!IMPORTANT]
> Không đặt TURN key ở Vercel, biến `VITE_*`, log hoặc commit; browser chỉ nhận credential ngắn hạn
> sau khi backend xác minh user đang sở hữu voice session.

### Đăng nhập Google

Quản trò phải đăng nhập Google mới tạo phòng hoặc khôi phục quyền quản trò; người chơi vẫn ẩn danh.
Luật này nằm trong `gw_require_host_account()` ở database.

1. Google Cloud Console → Google Auth Platform: điền tên app, trang chủ, link
   `https://ghostwolf.khanhnvd.click/privacy.html`; chỉ dùng scope `openid`, `email`, `profile`; chuyển
   sang **In production**.
2. Tạo OAuth client loại **Web application** với hai redirect URI:
   `https://ztyefvgplgafhfukmkxh.supabase.co/auth/v1/callback` và
   `http://127.0.0.1:54321/auth/v1/callback` (local).
3. Supabase Dashboard → Authentication: bật provider Google (dán Client ID và Secret), bật
   **Allow manual linking**.
4. Local: đặt `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` và `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`
   trong `supabase/.env`, rồi chạy lại `db:start`. Test tự động không cần bước này.

> [!IMPORTANT]
> Bật Google trên Supabase **trước** khi `db push` migration `20261223000000`, nếu không sẽ không ai
> tạo được phòng. `supabase config push` cần hai biến trên trong môi trường, nếu không sẽ ghi đè mất key.

### Frontend

Project Vercel `ghostwolf` nối với repo GitHub: mỗi lần push lên `main` tự build và deploy. Biến
`VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY` (publishable key) khai trong Vercel, không nằm
trong repo. Deploy tay:

```bash
npx vercel@latest deploy --prod
```

### Quản trị nền tảng

Thống kê, danh sách phòng, đóng phòng, mời ra, tắt chat, xoá tin và dọn dữ liệu nằm ở console riêng
`admin-hub`. Console gọi các hàm `admin_*` trong
[`supabase/migrations/20261029020000_admin_console.sql`](supabase/migrations/20261029020000_admin_console.sql)
bằng service-role key. Các hàm này chỉ service role gọi được, ghi mọi thao tác vào `admin_actions`
và không trả vai, kênh sói hay lựa chọn ban đêm.

## Tài liệu

| Tài liệu                                            | Nội dung                                            |
| --------------------------------------------------- | --------------------------------------------------- |
| [Luật game](docs/ruleset.md)                        | Bộ luật v2 — đọc trước khi đổi hành vi game         |
| [Hướng dẫn chơi từ xa](docs/remote-play.md)         | Luồng chơi từ xa, quyết định thiết kế, việc còn lại |
| [Quản trò tự động](docs/bot-host.md)                | Thiết kế ván không cần người làm quản trò           |
| [Vận hành production](docs/production-hardening.md) | Bảo mật, monitoring, cleanup và rollback production |
| [Hướng dẫn đóng góp](AGENTS.md)                     | Cấu trúc repo, quy ước code, kiểm thử và commit     |

<div align="center">
<sub>Ghostwolf · Ma Sói cho mọi bàn chơi, dù ngồi cạnh nhau hay cách xa nghìn cây số.</sub>
</div>
