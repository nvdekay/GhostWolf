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

Yêu cầu Node.js 20.19+ (khuyến nghị 22+), npm, Docker, Supabase CLI và Deno 2.x.

```bash
npm ci
npm run db:start
cp .env.example .env.local
supabase status
```

Điền anon key từ `supabase status` vào `.env.local`, sau đó chạy hai terminal:

```bash
npm run functions:serve   # game-command + player-command + voice-ice tại http://127.0.0.1:54329
npm run dev               # frontend tại http://localhost:5173
```

Mỗi trình duyệt hoặc cửa sổ ẩn danh là một người chơi khác. Để thử trên điện thoại cùng Wi-Fi, chạy `npm run dev -- --host` rồi mở `http://<IP-máy>:5173`; app tự ánh xạ backend local sang cùng hostname.

Voice dùng WebRTC audio P2P: Supabase chỉ lưu presence/signaling ngắn hạn, không ghi âm. Client
lấy ICE config từ `voice-ice`; TURN key dài hạn chỉ nằm trong Supabase secrets và function đổi
nó thành credential 6 giờ cho đúng user/session. Thiếu secret thì function trả STUN fallback.

Khi tạo phòng, quản trò nên mở “Mã khôi phục” và lưu riêng mã này. Nếu đổi hoặc mất thiết bị,
chọn “Khôi phục quản trò” ở trang chủ, nhập mã phòng cùng mã khôi phục; mã cũ sẽ bị vô hiệu và
thiết bị mới nhận một mã mới.

## Kiểm thử

```bash
npm run typecheck
npm run lint
npm test
deno check supabase/functions/game-command/index.ts supabase/functions/player-command/index.ts supabase/functions/voice-ice/index.ts
npm run build
npm run test:bundle
```

Integration và e2e chỉ chạy với Supabase/site local: nếu `SUPABASE_URL`, `FUNCTIONS_URL`, `VITE_SUPABASE_URL`, `VITE_FUNCTIONS_URL` hoặc `E2E_BASE_URL` trỏ ra ngoài `localhost`/`127.0.0.1`, test dừng ngay (`tests/local-guard.ts`) để không ghi dữ liệu giả vào DB thật. Cố ý chạy remote: thêm `ALLOW_REMOTE_TESTS=1`.

Sau khi `db:start` và `functions:serve` đang chạy:

```bash
npm run test:integration
npm run test:e2e
# Hoặc dùng trình duyệt đã cài: PW_CHANNEL=msedge npm run test:e2e
```

## Triển khai

Production dùng Supabase Free cho backend và Vercel (Hobby) cho frontend tại `ghostwolf.khanhnvd.click` (CNAME ở DNS Tenten trỏ về Vercel). Cấu hình Supabase hosted nằm trong `[remotes.production]` của `supabase/config.toml`; header bảo mật và rewrite nằm trong `vercel.json`.

Backend (khi đổi migration, Edge Function hoặc cấu hình auth):

```bash
supabase link --project-ref ztyefvgplgafhfukmkxh
supabase db push
supabase functions deploy game-command --use-api
supabase functions deploy player-command --use-api
supabase functions deploy voice-ice --use-api --no-verify-jwt
supabase config push --project-ref ztyefvgplgafhfukmkxh   # chạy không --yes trước để xem diff
```

Quản trị nền tảng (thống kê, danh sách phòng, đóng phòng, mời ra, tắt chat, xoá tin, dọn dữ liệu) nằm ở console riêng `admin-hub`. Console gọi các hàm `admin_*` trong `supabase/migrations/20261029020000_admin_console.sql` bằng service-role key. Các hàm này chỉ service role gọi được, ghi mọi thao tác vào `admin_actions` và không trả vai, kênh sói hay lựa chọn ban đêm.

Frontend: project Vercel `ghostwolf` nối với repo GitHub, mỗi lần push lên `main` tự build và deploy. Biến `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY` (publishable key) khai trong Vercel, không nằm trong repo. Deploy tay: `npx vercel@latest deploy --prod`.

Production TURN dùng `CLOUDFLARE_TURN_KEY_ID` và `CLOUDFLARE_TURN_API_TOKEN` trong Supabase
secrets. Không đặt TURN key ở Vercel, biến `VITE_*`, log hoặc commit; browser chỉ nhận credential
ngắn hạn sau khi backend xác minh user đang sở hữu voice session.

## Tài liệu

- [Luật game](docs/ruleset.md)
- [Hướng dẫn chơi từ xa](docs/remote-play.md)
- [Kế hoạch/kiến trúc chế độ từ xa](docs/remote-play-plan.md)
- [Checklist triển khai](docs/implementation-checklist.md)
- [Bảo mật, monitoring, cleanup và rollback production](docs/production-hardening.md)
- [Hướng dẫn đóng góp](AGENTS.md)
