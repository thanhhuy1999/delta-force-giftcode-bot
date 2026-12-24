# Bot báo giftcode Delta Force

Có hai cách chạy. Chỉ dùng một cách tại một thời điểm, vì hai bản cùng token sẽ giành tin nhắn của nhau.

## Cách 1: GitHub Actions (không cần bật máy)

1. Trên Telegram, nhắn `/newbot` cho **@BotFather**, đặt tên bot và chép token.
2. Trên GitHub, tạo một repo **public**, để trống.
3. Đưa code lên nhánh `main`, gồm cả thư mục `.github`. **Không đưa file `.env` lên.** Dùng `git` thì `.gitignore` đã tự chặn, còn kéo thả trên web thì phải tự bỏ file này ra.
4. Trong repo, vào **Settings → Secrets and variables → Actions → New repository secret**. Name: `BOT_TOKEN`, Secret: dán token.
5. Mở bot trên Telegram, gõ `/start`.
6. Vào tab **Actions → Quét giftcode → Run workflow** để chạy lượt đầu. Sau đó GitHub tự chạy.

Lưu ý:

- Lịch là khoảng 20 phút một lần, GitHub có thể chạy trễ khi đông. Đổi ở dòng `cron` trong `.github/workflows/giftcode.yml`.
- Các lệnh chỉ được trả lời ở lượt chạy kế tiếp.
- Bot tự commit file `state.enc` để nhớ code đã thấy. File này được mã hóa bằng khóa suy ra từ token. Đổi token thì bot quên hết, mọi người phải `/start` lại.
- Repo private cũng chạy được nhưng tốn phút miễn phí hằng tháng. Nên giãn lịch thành 30 phút trở lên.

## Cách 2: Chạy trên máy

Cần Node.js 20.12 trở lên, không phải cài thêm thư viện.

1. Trên Telegram, nhắn `/newbot` cho **@BotFather**, đặt tên bot và chép token.
2. Mở file `.env`, dán token vào sau `BOT_TOKEN=` rồi lưu. Ai có token là điều khiển được bot, nên đừng gửi cho người khác.
3. Bấm đúp `start.bat` và để cửa sổ đó mở.
4. Mở bot trên Telegram, gõ `/start`.

Bạn bè cũng nhận được thông báo nếu tự gõ `/start` với bot.

## Lệnh

| Lệnh | Tác dụng |
|---|---|
| `/start` | Bật thông báo |
| `/codes` | Các code chưa đánh dấu đã nhập (tối đa 30, kèm dòng gộp để chép hết) |
| `/done` | Đánh dấu đã nhập hết code hiện có, không nhắc lại |
| `/all` | Mọi code đang được đăng, kể cả đã nhập |
| `/check` | Quét ngay |
| `/status` | Trang nào đọc được, trang nào lỗi |
| `/stop` | Tắt thông báo |

## Cách hoạt động

- Bot quét 12 trang tổng hợp code. Chạy trên máy thì mỗi 15 phút một lần, đổi ở `CHECK_MINUTES` trong `.env` (tối thiểu 5).
- Lần đầu đọc một trang, bot chỉ ghi nhớ các code có sẵn. Từ đó code nào chưa từng thấy mới báo.
- Với cách 2, bot chỉ chạy khi máy bật và không ngủ. Mở lại máy thì bot quét tiếp và báo code xuất hiện trong lúc tắt, nếu trang vẫn còn đăng.
- Bot không đọc fanpage Facebook hay Discord của Garena, và không tự thử xem code còn dùng được không.

## Tự chạy khi mở máy (cách 2)

Nhấn `Win + R`, gõ `shell:startup`, rồi tạo shortcut của `start.bat` trong thư mục vừa mở.

## Các file

- `bot.mjs`: phần Telegram và lịch quét
- `sources.mjs`: danh sách trang và bộ lọc code, thêm trang mới ở `SOURCES`
- `check.mjs`: xem bot đọc được gì từ từng trang, chạy `node check.mjs`
- `.github/workflows/giftcode.yml`: lịch chạy trên GitHub
- `state.json` (trên máy) hoặc `state.enc` (trên GitHub): tự sinh ra, lưu code đã thấy và người đăng ký. Xóa file này là bot quên hết, mọi người phải `/start` lại.
