# Tủ Sách Nhà Thanh — Mini App Đọc Sách PDF (Windows & iPhone)

Đây là một **PWA (Progressive Web App)** giúp bạn tải về/cài đặt trực tiếp lên **máy tính Windows** và **điện thoại iPhone** như một ứng dụng độc lập, gửi file `.pdf` vào để lưu trữ và đọc **offline** (không cần mạng sau khi đã cài).

## Tính năng
- **Thêm & lưu sách PDF offline** ngay trên máy bằng IndexedDB (không tải file lên server).
- **Đọc thành tiếng theo từng câu**, câu đang đọc được tô hồng, tự sang trang.
- **Nút Đọc / Tạm dừng / Tiếp tục**, nút **Ngừng**, nút **câu trước / câu sau**.
- **Chọn giọng nữ / nam** (dùng Microsoft Edge để có giọng Hoài My & Nam Minh tự nhiên; máy không có giọng nam thì app giả lập bằng cách hạ tông).
- **Chỉnh tốc độ đọc** 0.5× – 2.5× (nút − / +, bấm vào số để về 1.0×).
- **Bấm vào chữ trên trang PDF** để đọc từ câu đó.
- **Nhớ đúng câu đang đọc**: mở lại app có banner "Đọc tiếp" để nghe tiếp từ chỗ dừng.
- **3 nền đọc**: Sáng / Giấy / Đêm; **đánh dấu trang**; ảnh bìa tự tạo.
- **Phím tắt**: `Space` đọc/tạm dừng, `←` `→` lật trang, `+` `-` phóng to; vuốt trái/phải trên iPhone.

---

## Cách cài đặt về Windows & iPhone

### 1. Chạy thử ngay trên Windows (Localhost)
Mở PowerShell trong thư mục này và chạy:
```powershell
npx --yes serve .
```
Mở Chrome hoặc Microsoft Edge truy cập `http://localhost:3000`, bấm nút **"Cài đặt App"** (hoặc biểu tượng cài đặt trên thanh địa chỉ) để cài thành app trên Windows.

### 2. Cài đặt lên iPhone (Cần HTTPS)
iOS Safari yêu cầu **HTTPS** để cài PWA ra Màn hình chính:
1. Đưa thư mục `pdf-reader-pwa` lên một host miễn phí có HTTPS (ví dụ: kéo thả thư mục này lên **Netlify Drop** `https://app.netlify.com/drop`, hoặc đẩy lên **GitHub Pages** / **Vercel**).
2. Mở link HTTPS đó bằng **Safari** trên iPhone.
3. Bấm nút **Chia sẻ (Share)** -> chọn **Thêm vào Màn hình chính (Add to Home Screen)**.
4. Mở app từ màn hình chính, bấm **+ Thêm sách PDF** để chọn file PDF từ Tệp (Files) / iCloud / Drive trên iPhone và đọc!
