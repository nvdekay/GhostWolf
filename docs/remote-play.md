# Hướng dẫn chơi từ xa

**Chơi từ xa** dành cho nhóm không ngồi cùng một địa điểm: mỗi người có thể ở một nơi khác nhau
và cần thiết bị riêng có Internet. Nếu mọi người ngồi cùng bàn hoặc cùng một địa điểm và muốn
quản trò điều hành chủ yếu trên một máy, hãy chọn **Chơi cùng phòng**.

## Chuẩn bị

Quản trò chọn **Tạo ván mới → Quản trò → Chơi từ xa**, cấu hình thời gian rồi gửi link hoặc mã
phòng. Mỗi người mở link trên thiết bị riêng, nhập tên và bấm **Sẵn sàng**. Server chỉ cho chốt
phòng khi tất cả người dùng thiết bị đã ready.

Một tài khoản chỉ có một tab điều khiển. Tab/thiết bị mở sau sẽ giành quyền; tab cũ chuyển sang
thông báo an toàn và không thể gửi lệnh.

Thiếu người thì quản trò bấm **Thêm bot** ở phòng chờ. Cần ít nhất 4 người chơi tính cả bot, chưa kể
quản trò; bot dùng chung giới hạn 30 người của phòng.

## Trong ván

1. Trong lobby, mọi người có thể bấm **Tham gia voice** để nghe. Mic mặc định tắt; bấm **Bật
   mic** khi muốn nói và **Tắt mic** hoặc **Rời voice** khi cần.
2. Quản trò chọn bộ vai, chia và gửi vai. Mỗi người tự mở thẻ và xác nhận đã nhớ.
3. Ban đêm, mọi người thấy màn chờ trung tính; đúng actor mới nhận prompt riêng. Lựa chọn chỉ có
   hiệu lực khi hiện “Đã ghi nhận”. Có thể cập nhật trước deadline.
4. Bầy Sói có chat chữ và voice kín chỉ ở bước Sói. Quản trò, Dân làng và người ngoài không thể
   đọc signaling hoặc tham gia kênh. Hòa lựa chọn thì không cắn ai.
5. Tiên tri giữ kết quả trong **Sổ riêng**; Cặp đôi, đồng đội Sói và trạng thái bị mê hoặc được
   gửi riêng, không nằm trong public state.
6. Ban ngày, chat chữ/voice chỉ mở trong phase thảo luận. Người chết có thể nghe nhưng không bật
   mic; khi vote bắt đầu, chat và voice khóa.
7. Mỗi người còn quyền bầu gửi một ứng viên hoặc phiếu trắng. Chỉ tổng phiếu được công khai sau
   khi host khóa; phiếu Trưởng làng được server cộng trọng số.
8. Người chết chỉ đọc trạng thái/chat công khai và không còn quyền hành động, vote hay chat Sói.

## Mất mạng và quá hạn

Refresh hoặc reconnect sẽ dựng lại phase, prompt, lựa chọn đã gửi và lịch sử chat từ server.
Deadline dùng giờ server; timer trên trình duyệt chỉ để hiển thị. Host có thể gia hạn 30 giây hoặc
ghi nhận bỏ lượt hộ người mất kết nối. Các thao tác này đều có audit log.

## Riêng tư

Vai, prompt, submission, kết quả soi và chat Sói được bảo vệ bằng RLS; UI không nhận dữ liệu rồi
che bằng CSS. Chat Sói chỉ được công khai sau khi kết thúc nếu phòng bật tùy chọn tương ứng.
Chat của phòng đã đóng được xóa theo lịch retention 30 ngày.

Voice dùng WebRTC P2P và không ghi âm. Database chỉ giữ session/signaling ngắn hạn; mỗi kênh tối
đa 16 người voice đồng thời. Mic luôn bắt đầu ở trạng thái tắt và trình duyệt chỉ xin quyền khi
người dùng chủ động bật mic.

## Bot lấp chỗ trống

Bot là một `room_members` có `bot = true`, không có tài khoản nên không máy nào đọc hay gửi thay nó.
Khi quản trò **Khóa lượt**, `game-command` tính lựa chọn cho các bot chưa có hành động
(`_shared/bots.ts`) rồi áp dụng cùng lựa chọn của người thật; còn người thật chưa gửi thì vẫn phải chờ.

- Bot chỉ được đưa prompt và Sổ riêng của chính nó, không bao giờ nhận `GameState`.
- Sói bot theo mục tiêu của Sói thật để không làm hòa phiếu. Tiên tri bot bầu Sói mình đã soi ra. Còn
  lại chọn ngẫu nhiên, không hại đồng đội hay người yêu.
- Lượt đêm chỉ có bot thì nút khóa mở sau 4–9 giây, để cả phòng không đoán được vai đó là bot.
- Bot không chat, không vào voice và không tính vào số lượt vào phòng ở trang quản trị.

## Không cần quản trò

**Chơi ngay với bot** (một mình, không cần đăng nhập) và **Không cần quản trò** (phòng nhóm) để server
tự điều hành ván. Người tạo phòng nhóm cũng là người chơi và không xem được bí mật. Thiết kế, nhịp từng
bước và cách xử lý AFK nằm ở [bot-host.md](bot-host.md).

## Chơi thử với bot (chỉ local)

Cần `npm run db:start` và `npm run functions:serve`.

```bash
npm run bots              # 5 bot tự chơi trọn một ván, in diễn biến ra terminal
npm run bots -- ABC234    # 5 bot vào phòng từ xa bạn đang mở ở localhost và chơi cùng bạn
npm run bots -- ABC234 8  # đổi số bot
```

Khi vào phòng của bạn, bot tự sẵn sàng, xem vai, hành động ban đêm và bỏ phiếu; bạn làm quản trò.
Bot dừng khi phòng đóng hoặc bấm Ctrl+C.

## Âm thanh và chuyển cảnh

Hiệu ứng chỉ suy ra từ dữ liệu công khai (`src/app/moments.ts`), nên không lộ vai hay lượt bí mật.
Đến lượt hành động ban đêm máy **không** kêu hoặc rung: người ngồi cạnh hay mic đang mở có thể nghe
thấy. Chơi cùng phòng thì chỉ máy quản trò phát tiếng.

## Quyết định thiết kế

| Quyết định                  | Giá trị hiện tại                                     |
| --------------------------- | ---------------------------------------------------- |
| Quản trò                    | Vai trò riêng, không tham gia với tư cách người chơi |
| Sói hòa phiếu               | Không cắn ai                                         |
| Chat Sói sau trận           | Công khai mặc định, có cấu hình tắt                  |
| Phiếu ban ngày              | Chỉ công khai tổng sau khi khóa                      |
| Xóa tin                     | Chỉ quản trò                                         |
| Hai thiết bị cùng tài khoản | Thiết bị mới giành quyền điều khiển                  |
| Thông báo người bị mê hoặc  | Có, qua thông báo riêng                              |
| Voice                       | Mic mặc định tắt, không ghi âm; không có video       |
| Browser notification        | Chưa có                                              |
| Chat phòng đã đóng          | Giữ 30 ngày                                          |

## Việc còn lại

1. Kiểm tra trên iOS/Android thật: bàn phím ảo che nút chính, focus/keyboard, voice trên mạng thật.
2. Closed beta vòng 1: 6–8 người, trộn Wi-Fi/4G/5G; sửa lỗi blocker rồi chạy lại bộ test.
3. Closed beta vòng 2: 12–16 người, chủ động tạo reconnect, takeover và AFK.
4. Chỉ mở rộng khi beta đạt các chỉ số:
   - Ít nhất 80% phòng đã bắt đầu đi tới kết quả.
   - Ít hơn 2% lệnh người chơi thất bại không do validation.
   - Reconnect trong vòng 5 giây ở mạng bình thường.
   - Không có sự cố đọc chéo vai, prompt hoặc chat bí mật.
   - Ván 12 người không cần quản trò nhập hộ khi mọi người online.
   - Người mới hiểu trạng thái gửi hành động mà không cần hướng dẫn ngoài ứng dụng.

## Hướng phát triển

Chat nghĩa địa; kênh riêng cho Cặp đôi; push notification/PWA; chế độ bất đồng bộ; khai báo action
cho vai tùy chỉnh; quản trò cùng chơi; spectator có delay; matchmaking và phòng công khai; replay
theo timeline; thống kê chất lượng kết nối TURN/WebRTC (không chứa nội dung audio).
