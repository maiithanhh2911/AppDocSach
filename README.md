# Sách PDF — Mini App Đọc Sách (Windows & iPhone)

Đây là một **PWA (Progressive Web App)** giúp bạn tải về/cài đặt trực tiếp lên **máy tính Windows** và **điện thoại iPhone** như một ứng dụng độc lập, gửi file `.pdf` vào để lưu trữ và đọc **offline** (không cần mạng sau khi đã cài).

## Tính năng
- **Thêm & lưu sách PDF offline** ngay trên máy bằng IndexedDB (không tải file lên server).
- **Tự động tạo ảnh bìa** từ trang 1 và lưu tiến độ đọc (đang đọc đến trang nào).
- **3 chế độ nền đọc**: Sáng ☀️ / Giấy ngà 📜 / Tối 🌙.
- **Đánh dấu trang (Bookmark)** và nhảy nhanh tới trang đã lưu.
- **Đọc thành tiếng (🔊)** nội dung trang PDF (với PDF có lớp chữ selectable text).
- **Điều khiển tiện lợi**: Vuốt trái/phải trên iPhone, phím mũi tên `←` `→` và `+` `-` trên Windows.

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
