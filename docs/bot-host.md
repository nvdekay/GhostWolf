# Thiết kế: Quản trò tự động

> Trạng thái: **đã làm, chưa phát hành**. Ngày 2026-12-26. Cờ `app_status.auto_host_enabled` mặc định tắt.
>
> Code khác bản thiết kế ở các điểm sau:
>
> - Trên giao diện, phòng nhóm nằm ở mục **Không cần quản trò**; luyện tập là **Chơi ngay với bot**.
> - Giờ server nằm trong phản hồi `advance` (`now`), không đọc từ header `Date`.
> - Luyện tập gộp công bố sáng vào thảo luận. Bị loại thì ván tự chạy nhanh tới kết quả, chỉ có thêm
>   nút **Chơi ván mới**.
> - Luyện tập không có chat vì bot không nói.

Ván từ xa không cần người làm quản trò. Server điều hành, mọi người trong phòng đều có vai, bot lấp
chỗ trống. Một người cũng chơi được.

Trên giao diện gọi là **Quản trò tự động**, không gọi là "Bot", để không lẫn với bot người chơi.

## 1. Phạm vi

| Có trong bản đầu                                 | Chưa làm                                             |
| ------------------------------------------------ | ---------------------------------------------------- |
| **Luyện tập**: 1 người + bot, không cần Google   | Bot biết chat, tố, bênh, khai vai                    |
| **Phòng nhóm**: từ 1 người thật, tổng 4–30 người | Chơi cùng phòng (`local`) với quản trò tự động       |
| Cả 11 vai chuẩn                                  | Vai tùy chỉnh (cần quản trò xử lý tay)               |
| Tự chuyển bước, tự bỏ lượt người AFK             | Hoàn tác, sửa tay, hồi sinh, đổi quản trò            |
| Chat, voice và kênh Sói như phòng từ xa hiện tại | Chức Trưởng làng (engine hiện cần quản trò chỉ định) |

## 2. Trải nghiệm người dùng

### 2.1 Nguyên tắc "không khựng"

1. **Luôn biết đang chờ gì.** Không màn hình nào chỉ có vòng xoay; luôn có một câu dẫn và việc kế tiếp.
2. **Không chờ người đã xong.** Mọi người thật gửi xong thì đi tiếp, không đợi hết giờ.
3. **Không chờ bot.** Bot chỉ "nghĩ" đủ lâu để giữ bí mật; luyện tập thì gần như ngay lập tức.
4. **Không ai chặn được cả bàn.** AFK, rời phòng, mất mạng đều có đường đi tiếp.
5. **Không phạt người chơi một mình.** Luyện tập không giới hạn giờ; khóa máy rồi quay lại vẫn đúng chỗ cũ.
6. **Mất mạng không mất lượt oan.** Cả phòng cùng rớt thì ván tạm dừng, không tự bỏ lượt.

### 2.2 Luyện tập

```text
Trang chủ ──[Chơi ngay với bot]──▶ Bảng chọn: tên, số người (6 / 8 / 10) ──[Bắt đầu]──▶ Lật thẻ vai
                                                                                            │
      ┌───────────────[Chơi lại]──── Kết quả ◀── Ngày / Đêm … ◀── Đêm 1 ◀──[Tôi đã nhớ vai]─┘
```

- Hai chạm từ trang chủ tới lúc nhận vai. Tên điền sẵn từ lần trước, số người mặc định 8. Không có
  phòng chờ, mã phòng hay nút Sẵn sàng.
- Tải trước chunk `PlayerRoom` khi mở bảng chọn. Lúc server tạo ván thì hiện hoạt ảnh xáo bài, nên
  khoảng chờ trở thành một phần của trò chơi.
- Ban ngày bot không nói, nên **bỏ đồng hồ thảo luận**. Người chơi đọc tin sáng, xem Sổ riêng rồi bấm
  **Vào bỏ phiếu**.
- Bị loại thì ván tự chạy nhanh tới kết quả (mỗi bước khoảng 1–2 giây); có nút **Chơi ván mới**.
- Đóng tab rồi mở lại: quay về đúng bước nhờ route đã lưu. Bấm **Chơi ngay** lần nữa thì phòng luyện
  tập cũ tự đóng.

### 2.3 Phòng nhóm

```text
Ván mới ──[Không cần quản trò]──▶ Cấu hình ngắn ──▶ Phòng chờ ──[Bắt đầu]──▶ Lật thẻ ──▶ Đêm 1
                                                     ▲
                               Bạn bè mở link, nhập tên, Sẵn sàng
```

- Người tạo là **chủ phòng**: cũng là người chơi, cũng có vai, **không thấy bí mật nào**. Tạo phòng
  nhóm vẫn cần Google như hiện nay.
- Cấu hình chỉ hỏi nhịp chơi: **Nhanh / Vừa / Thong thả** (thảo luận 90 / 180 / 300 giây; đêm
  30 / 45 / 60 giây; phiếu 30 / 45 / 60 giây). Bộ vai lấy gợi ý theo số người, có mục "Tùy chỉnh".
- Phòng chờ có **Thêm bot cho đủ N người**. Nút **Bắt đầu** làm trọn chuỗi chốt, chọn bộ vai, chia và
  gửi vai. Chưa bắt đầu được thì nút nói rõ lý do: "Chờ Lan sẵn sàng", "Còn thiếu 1 người".
- Thảo luận có nút **Sẵn sàng bỏ phiếu (2/5)**. Mọi người thật còn sống bấm thì sang bỏ phiếu sớm.
- Hết ván, chủ phòng bấm **Chơi lại**; mọi máy tự sang ván mới, không phải vào lại phòng.

### 2.4 Lời dẫn

Quản trò tự động nói qua một dòng cố định ở đầu màn hình:

| Lúc                | Lời dẫn                                                      |
| ------------------ | ------------------------------------------------------------ |
| Xem vai            | "Xem vai của bạn. Ván bắt đầu khi mọi người đã nhớ vai."     |
| Đêm, chưa tới lượt | "Cả làng đang ngủ. Tới lượt thì bạn sẽ được gọi."            |
| Đêm, tới lượt      | "Bạn được gọi. Chọn một người."                              |
| Đã gửi             | "Đã ghi nhận. Chờ đêm trôi qua…"                             |
| Sáng               | "Trời sáng. Đêm qua Lan đã bị loại." / "… không ai bị loại." |
| Hòa phiếu          | "Hòa phiếu. Bầu lại giữa Lan và Minh."                       |
| Hòa lần hai        | "Vẫn hòa. Hôm nay không ai bị loại."                         |

Lời dẫn chỉ dựng từ `public_state`, loại phase và prompt của chính người đó. Không bao giờ nói vai nào
đang được gọi: người khác không được biết ván đang ở bước nào của đêm.

### 2.5 Nhịp từng bước

| Bước                  | Luyện tập          | Phòng nhóm                                            |
| --------------------- | ------------------ | ----------------------------------------------------- |
| Xem vai               | Chờ người chơi bấm | Mọi người thật đã xem, hoặc 60 giây                   |
| Bước đêm, chỉ có bot  | 1–2 giây           | Ngẫu nhiên 4–9 giây                                   |
| Bước đêm, có người    | Gửi là đi tiếp     | Đã gửi đủ **và** qua mức sàn 4–9 giây, hoặc hết giờ   |
| Bước đêm, vai đã chết | 1–2 giây           | Ngẫu nhiên 4–9 giây, giống bước của bot               |
| Kết quả soi           | Chờ người chơi bấm | Bấm "Đã xem", hoặc 15 giây                            |
| Công bố sáng          | Chờ người chơi bấm | 6 giây                                                |
| Thảo luận             | Chờ người chơi bấm | Tất cả sẵn sàng, hoặc hết giờ                         |
| Bỏ phiếu              | Gửi là đi tiếp     | Đủ phiếu rồi chờ thêm 3 giây để kịp đổi, hoặc hết giờ |
| Kết quả phiếu         | Chờ người chơi bấm | 6 giây                                                |
| Phát súng Thợ săn     | Gửi là đi tiếp     | Gửi là đi tiếp, hoặc hết giờ đêm                      |

Bầy Sói có nhiều người thật: cùng mục tiêu thì chờ thêm 3 giây rồi khóa; còn khác nhau thì chờ tới hết
giờ để họ bàn tiếp. Không còn người thật nào sống thì mọi bước dùng nhịp nhanh và bỏ qua thảo luận.

**Chống mất lượt vào giây chót:** còn 2 giây mà đã chọn nhưng chưa bấm gửi thì máy tự gửi lựa chọn đó.
Thẻ ghi sẵn: "Hết giờ sẽ tự gửi lựa chọn này."

### 2.6 Khi có sự cố

| Tình huống                      | Người chơi thấy gì và ván làm gì                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------- |
| Một người AFK                   | Hết giờ thì bỏ lượt. Từ lượt thứ ba liên tiếp chỉ chờ 10 giây; có thao tác lại thì về bình thường |
| Một người rời phòng giữa ván    | Bot chơi tiếp vai đó, chỉ với prompt và Sổ riêng của ghế đó. Hộp xác nhận nói rõ điều này         |
| Chủ phòng rời                   | Quyền chủ phòng tự chuyển cho người vào sớm nhất. Ván không bị ảnh hưởng                          |
| Người thật cuối cùng rời        | Phòng đóng                                                                                        |
| Cả phòng mất mạng hoặc khóa máy | Ván đứng yên. Người đầu tiên quay lại thì bước đang dở được mở thêm 20 giây, không ai bị bỏ lượt  |
| Sự kiện Realtime bị mất         | Phản hồi `advance` có số thứ tự phase; máy thấy mình cũ hơn thì tự tải lại                        |
| Server lỗi tạm thời             | Giữ nguyên màn hình, thử lại sau 1, 2, 4 giây. Sau 8 giây mới hiện "Đang nối lại với quản trò…"   |

## 3. Quyền và bí mật

### 3.1 Vấn đề

`rooms.host_id` hiện vừa là "người tạo phòng" vừa là "người xem được mọi bí mật": `is_game_host` mở
`game_secrets`, `assignments`, `game_prompts`, `game_action_submissions`, `private_knowledge` và
`private_notices`. Người tạo phòng mà cũng chơi thì đọc được vai của cả bàn qua API, dù UI có giấu.

### 3.2 Quyết định: phòng tự động không có `host_id`

```sql
alter table public.rooms alter column host_id drop not null;
alter table public.rooms add column owner_id uuid references auth.users (id) on delete cascade;
alter table public.rooms add column practice boolean not null default false;
alter table public.rooms add constraint rooms_one_authority check (num_nonnulls(host_id, owner_id) = 1);
```

| Loại phòng        | `host_id` | `owner_id` | Ai điều hành ván |
| ----------------- | --------- | ---------- | ---------------- |
| Quản trò là người | người tạo | null       | `host_id`        |
| Tự động           | null      | người tạo  | Server           |

Mọi policy so `host_id = auth.uid()` sẽ **tự từ chối** chủ phòng. Quên sửa một policy thì kết quả là
thiếu quyền, không phải lộ vai. Phương án giữ `host_id` rồi thêm cờ `bot_host` bị loại vì ngược lại:
quên một chỗ là lộ.

Không có RPC nào đổi phòng tự động thành phòng có quản trò; ràng buộc trên cũng chặn
`recover_room_host` gán `host_id` vào phòng tự động.

### 3.3 Bẫy `NULL`: bắt buộc vá trong cùng migration

RLS an toàn với `NULL`, nhưng `if` trong plpgsql thì không: điều kiện `NULL` làm bước kiểm tra bị bỏ
qua. Các hàm sau sẽ **mở quyền nhầm hoặc hỏng** nếu chỉ bỏ `not null`:

| Hàm                  | Hiện tại                          | Hậu quả khi `host_id` là null                                     | Cách vá                   |
| -------------------- | --------------------------------- | ----------------------------------------------------------------- | ------------------------- |
| `gw_host_room`       | `r.host_id <> auth.uid()`         | **Bất kỳ ai** cũng qua được kiểm tra quản trò                     | `is distinct from`        |
| `send_chat_message`  | `host_user := r.host_id = uid`    | Người ngoài phòng chat được; mute và chặn người chết mất tác dụng | `coalesce(…, false)`      |
| `gw_voice_can_read`  | như trên                          | Người ngoài phòng nghe được voice sảnh và ban ngày                | `coalesce(…, false)`      |
| `gw_count_host_game` | chèn `host_id` vào cột `not null` | Commit lỗi khi sang Đêm 2, **ván kẹt**                            | Bỏ qua khi `host_id` null |
| `find_room`          | `r.host_id = auth.uid()`          | `is_host` là null                                                 | `coalesce(…, false)`      |

Trước khi viết migration phải rà lại mọi hàm có `host_id` trong định nghĩa **đang chạy**
(`pg_get_functiondef`), vì vài hàm đã bị vá bởi migration sau. Trong đó có các hàm `admin_*`.

### 3.4 Chủ phòng được làm gì

Hàm mới `gw_owner_room(p_room)` kiểm tra `owner_id is not distinct from auth.uid()` và chưa đóng.

- **Được:** thêm bot, mời ra và bắt đầu khi còn ở phòng chờ; xóa tin, tắt chat; chơi lại; đóng phòng.
- **Không được:** khóa lượt, gia hạn, bỏ lượt hộ, sửa phiếu, xem trạng thái, mời ra giữa ván.

`game-command` vẫn từ chối mọi lệnh `scope: 'game'` vào phòng tự động, vì `loadRoom` so `host_id`.

### 3.5 Kênh lộ gián tiếp

Thành viên đọc được `remote_phases` qua API, nên những cột sau cũng là bí mật trong phòng tự động:

| Dữ liệu                                     | Lộ điều gì                          | Xử lý                                                            |
| ------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------- |
| `required_count`, `submitted_count` ban đêm | Số Sói; vai đang gọi đã chết (0)    | Ghi 0 cho mọi bước đêm; số thật nằm trong `remote_phase_secrets` |
| `deadline` ban đêm                          | Lượt của người (45s) hay bot (4–9s) | Ghi null; người có lượt đọc hạn từ prompt của mình               |
| Thời gian chờ trong phản hồi `advance`      | Như trên                            | Phòng nhóm luôn trả một số cố định ban đêm                       |
| Bước đêm biến mất khi vai chết              | Vai đã chết                         | `callDeadRoles` luôn bật, không cho tắt                          |
| Bước ngắn bất thường                        | Bot hay người                       | Mức sàn 4–9 giây áp dụng cho mọi bước                            |

Còn lại một dấu hiệu chấp nhận được: bước kéo dài hơn 9 giây chắc chắn có người thật. Che hẳn thì mọi
bước đêm phải dài 45 giây, đánh đổi quá đắt với sự mượt mà.

## 4. Điều hành ván

### 4.1 Hàm thuần `_shared/director.ts`

```ts
type Decision =
  | { kind: 'wait'; until: number | null } // null: chờ người chơi, không giới hạn
  | { kind: 'reopen'; seconds: number } // cả phòng vừa quay lại
  | { kind: 'apply'; commands: Command[] }

function decide(input: DirectorInput): Decision
```

`DirectorInput` gồm `GameState`, phase, prompt, submission, giờ server, danh sách ghế người thật còn
hoạt động và loại phòng. Hàm không đọc DB hay đồng hồ, nên test được từng tình huống.

| Trạng thái                    | Lệnh engine                                        |
| ----------------------------- | -------------------------------------------------- |
| Đã gửi vai, đủ người xem      | `start`                                            |
| Có `winner`                   | `finish`                                           |
| Có hiệu ứng chờ               | `effect.resolve` từ submission                     |
| Bước đêm                      | `aggregateRemoteAction` (đã có)                    |
| Hết bước đêm                  | `night.end`, **gộp vào cùng commit** với bước cuối |
| Công bố / thảo luận           | `day.goto` bước kế tiếp                            |
| Bỏ phiếu                      | `aggregateRemoteVote` (đã có)                      |
| Kết quả: một người cao nhất   | `vote.eliminate`                                   |
| Kết quả: hòa lần đầu          | `vote.revote`                                      |
| Kết quả: hòa khi đang bầu lại | `vote.skip`                                        |
| Ngày đã xong                  | `night.start`                                      |
| Quá Ngày 30                   | `finish` với `team: 'none'`, chặn ván vô tận       |

**Khi gộp lệnh, phải gom Sổ riêng và thông báo ở từng trạng thái trung gian.** `night.end` đặt
`s.night = null`, còn `remoteProjection` đọc `s.night.actions`. Chỉ chiếu trạng thái cuối thì người vừa bị
Người thổi sáo mê hoặc (bước cuối của đêm) sẽ không nhận được thông báo.

Lệnh sinh từ lựa chọn của người chơi mà engine từ chối thì đổi sang phương án bỏ lượt của bước đó
(`timeout`, `vote.skip` hoặc `target: null`) và ghi log mã lỗi. Một dữ liệu xấu không được làm kẹt ván.

### 4.2 Ai gọi `decide`

Thêm vào `game-command` một scope, gọi được bởi **mọi thành viên đang hoạt động** của phòng tự động:

```ts
{ scope: 'advance', gameId: string, sequence: number }
// → { result: 'advanced' | 'wait' | 'stale', sequence: number, retryMs: number }
```

Máy người chơi chỉ nói "xem giúp đã tới lúc chưa"; nó không gửi kết quả hay giờ của mình. Server tự
quyết theo giờ server, nên gọi sớm, gọi dồn hay gọi giả đều vô hại.

```text
Máy A: gửi lựa chọn ─▶ player-command ─▶ lưu submission
Máy A: advance(seq 7) ─▶ game-command ─▶ decide ─▶ applyCommand ─▶ commit_game ─▶ seq 8
Máy B: advance(seq 7) ─▶ stale, seq 8 ─▶ tải lại nếu đang cũ
Realtime ─▶ mọi máy tải snapshot mới
```

- **Chống chạy hai lần:** `commandId` do server sinh cố định từ `gameId` + `sequence`. Hai máy gọi cùng
  lúc thì `commit_game` chỉ nhận một; máy kia nhận kết quả trùng hoặc `REVISION_CONFLICT`, cả hai đều
  xử lý như `stale`, không báo lỗi cho người chơi.
- **Khi nào gọi:** ngay sau khi gửi lựa chọn, khi hết hạn đã biết, và theo `retryMs` (2 giây) lúc chờ.
- **Ai gọi:** người online có ghế nhỏ nhất gọi chính. Máy khác chỉ gọi khi phase đứng yên quá
  `retryMs` cộng 1 giây cho mỗi thứ hạng. Máy chính bị trình duyệt làm chậm vì chạy nền thì máy sau tự
  thế.
- **Cả phòng cùng vắng:** lời gọi đầu tiên tới sau hạn hơn 20 giây nghĩa là không ai canh, nên trả
  `reopen` thay vì bỏ lượt.

Phương án đã loại: `pg_cron` gọi Edge Function mỗi giây (thêm hạ tầng, chạy cả khi không ai chơi) và để
Edge Function tự ngủ rồi chạy tiếp (instance có thể bị tắt giữa chừng, ván kẹt).

### 4.3 Dữ liệu thêm

- `remote_phase_secrets`: thêm `not_before` (mức sàn), `deadline`, `required_count`. Bảng này không có
  policy đọc nào cho client.
- `remoteProjection` nhận thêm cấu hình phòng tự động: che số ban đêm, bỏ hạn ở luyện tập, và phát
  prompt loại **`continue`** ở công bố, thảo luận, kết quả phiếu.

`continue` dùng lại nguyên đường prompt → submission đang có: `min = max = 0`, giống `seer_result`. Nhờ
vậy "Vào bỏ phiếu" và "Sẵn sàng bỏ phiếu (2/5)" không cần bảng hay RLS mới. Prompt này có thẻ giao diện
riêng, không dùng tiêu đề "Chỉ bạn nhìn thấy".

- `answerForBots` coi ghế có `bot = true` **hoặc** `status <> 'active'` là ghế bot chơi.

### 4.4 Tạo và bắt đầu ván

| Việc              | Đường đi                                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Luyện tập         | `game-command` `scope: 'practice'`: đóng phòng luyện tập cũ, tạo phòng, ghế, bot, chia và gửi vai trong **một** lần gọi |
| Tạo phòng nhóm    | RPC `create_auto_room(p_name, p_player_name, p_options)`: cần Google, tạo luôn ghế của chủ phòng                        |
| Bắt đầu, chơi lại | `game-command` `scope: 'owner'`: chốt phòng, bộ vai, chia, gửi                                                          |

RPC tạo phòng luyện tập chỉ cấp cho `service_role`, nhận user id đã xác minh từ JWT. Server ép
`mode = 'remote'`, `chief = false`, `callDeadRoles = true` cho mọi phòng tự động.

**Chống lạm dụng:** mỗi người một phòng luyện tập mở, tối đa 20 phòng mỗi giờ. Cron đóng phòng luyện tập
không hoạt động quá 24 giờ. Chế độ bảo trì vẫn chặn phòng mới nhờ trigger sẵn có.

## 5. Thay đổi phía client

| Nơi                                | Thay đổi                                                                     |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| `HomeScreen`                       | Nút **Chơi ngay với bot** và bảng chọn                                       |
| `ChooseScreen`                     | Lựa chọn thứ ba: **Quản trò tự động**                                        |
| `src/features/auto/` (mới)         | Bảng luyện tập, cấu hình, phòng chờ của chủ phòng, lời dẫn                   |
| `src/features/auto/useDirector.ts` | Gọi `advance`: chọn máy chính, lịch thử lại, tải lại khi cũ                  |
| `PlayerRoom`                       | Phòng chờ và kết quả có nút của chủ phòng; câu chữ không nhắc "chờ quản trò" |
| `RemotePlayerGame`                 | Lời dẫn, thẻ `continue`, tự gửi giây chót, xem nhanh khi đã bị loại          |
| `services/types.ts`                | `host_id: string \| null`, `owner_id`, `practice`                            |

Phòng tự động luôn dùng route `player`, kể cả với chủ phòng, nên không bao giờ mở `HostRoom`. Đồng hồ
đếm ngược hiện so giờ máy với giờ server; máy lệch giờ sẽ hiện sai, nên sửa luôn bằng độ lệch tính từ
header `Date` của phản hồi (cần thêm vào `Access-Control-Expose-Headers`).

## 6. Mục tiêu cần đo

Đây là mục tiêu, chưa phải số đo:

| Chỉ số                                                            | Mục tiêu   |
| ----------------------------------------------------------------- | ---------- |
| Bấm Bắt đầu luyện tập → thấy thẻ vai (p95)                        | ≤ 2,5 giây |
| Gửi lựa chọn → nút phản hồi                                       | ≤ 100 ms   |
| Người cuối gửi xong → màn hình bước mới (p95, không tính mức sàn) | ≤ 1,5 giây |
| Đêm luyện tập 8 người, không tính lúc người chơi nghĩ             | ≤ 12 giây  |
| Ván đứng yên quá 15 giây khi có người online và đã đến hạn        | 0          |
| Ván bắt đầu đi tới kết quả                                        | ≥ 80%      |

Ghi thống kê không định danh theo ván: luyện tập hay nhóm, số người thật, có kết thúc không, có chơi lại
không. Số này quyết định có làm bot biết nói hay không.

## 7. Kiểm thử

- **Unit `director`:** từng dòng ở bảng 4.1 và 2.5; Sói bất đồng; AFK; `reopen`; thông báo mê hoặc khi gộp `night.end`; lệnh bị engine từ chối.
- **Unit mô phỏng:** 2.000 ván có seed, 4–30 người, trộn AFK và rời phòng. Ván nào cũng phải kết thúc.
- **Integration bí mật:** chủ phòng tự động gọi thẳng API đọc từng bảng ở mục 3.1, chỉ được thấy dữ liệu
  của mình. Người ngoài phòng gọi mọi RPC `host_*`, chat và voice đều bị từ chối (mục 3.3).
- **Integration điều phối:** 5 máy gọi `advance` cùng lúc chỉ tăng một phase; phase đêm không lộ số hay
  hạn; ván đi qua Đêm 2; chủ phòng rời thì quyền được chuyển.
- **Hồi quy:** toàn bộ test phòng có quản trò người phải chạy nguyên, không sửa.
- **E2E:** luyện tập từ trang chủ tới kết quả rồi chơi lại; hai người + bot; tải lại trang giữa lượt; một
  máy ngắt mạng.

## 8. Thứ tự triển khai

Mỗi bước tự chạy được và không đổi hành vi phòng hiện tại.

1. **Khóa quyền:** migration `owner_id`, vá các hàm ở 3.3 và test bí mật. Làm trước vì rủi ro nhất.
2. **Điều hành:** `director.ts`, unit test, mô phỏng ván.
3. **Server:** projection che bí mật, `scope: 'advance'`, `'practice'`, `'owner'`.
4. **Luyện tập:** UI và E2E. Đây là bản đầu có thể cho người ngoài thử.
5. **Phòng nhóm:** phòng chờ, chuyển chủ phòng, bot chơi thay, chơi lại.
6. **Đo và chỉnh nhịp**, rồi mới quyết định bot biết nói.

Phát hành theo thứ tự migration → functions → frontend. Thêm cờ `auto_host_enabled` vào `app_status()`,
mặc định tắt: tắt cờ là ẩn nút và chặn tạo mới, ván đang chơi vẫn chạy tới hết.

`admin-hub` phải sửa cùng lúc: `hostId` có thể null (trang phòng đang link thẳng tới quản trò), và cần
hiện chủ phòng cùng loại phòng.

## 9. Quyết định đã chốt

| Câu hỏi                        | Mặc định trong bản này                                  |
| ------------------------------ | ------------------------------------------------------- |
| Luyện tập có cần Google không? | Không, giới hạn như mục 4.4                             |
| Người rời giữa ván             | Bot chơi tiếp vai đó, thay vì loại khỏi ván             |
| Hòa phiếu                      | Bầu lại một lần, vẫn hòa thì không ai bị loại           |
| Công bố vai khi bị loại        | Luyện tập: bật để dễ học. Phòng nhóm: chủ phòng tự chọn |
