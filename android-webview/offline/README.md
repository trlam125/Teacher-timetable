# Smart TKB Offline — bản thử nghiệm

Module Android độc lập `:offline`, application ID `vn.smarttkb.offline`. Có thể cài song song với ứng dụng WebView online. Mở thẳng dữ liệu cục bộ; không có đăng nhập, đăng ký hoặc quên mật khẩu.

## Trạng thái

Đã có mã nguồn cho giao diện nội bộ, lưu SQLite, dữ liệu và ràng buộc, chỉnh tiết theo cụm, ghim, xem trước sửa sau xếp, lịch sử/khôi phục, thùng rác, xuất Excel, đọc/kiểm tra/nhập tệp lịch, sao lưu `.smarttkb`, nhập online bằng OTP và đồng bộ lên bằng OTP.

Phiên bản **0.2.0-preview**, versionCode **2**, có APK cho ARM64 và x86_64. Đã chạy **36 kiểm thử cục bộ**; build APK và Android lint qua với **0 lỗi, 1 cảnh báo** phiên bản WebKit mới hơn. Máy giả lập Android 15/API 35 x86_64 được kiểm tra đúng tên AVD, bật chế độ máy bay, tắt Wi-Fi và xác nhận không có mạng mặc định trước khi thử.

**OR-Tools/CP-SAT C++ 9.12.4544 chạy trong Android qua JNI**, dùng chung bộ dựng ràng buộc và kiểm tra lịch với web. Đã giải trực tiếp 900/900 tiết trên dữ liệu tổng hợp 30 lớp và 288/288 tiết có tiết đôi bắt buộc/ghim; kiểm tra hủy trước và trong lúc giải. Phiên bản C++ được kiểm tra khi nạp, checksum thư viện được kiểm tra trước build. Xem [nguồn native, giấy phép và cách dựng lại](NATIVE.md). AI, chat trực tuyến, email và chia sẻ bằng liên kết không nằm trong nghiệp vụ offline.

Kiểm tra tệp hỗ trợ XLSX/XLSM/XLS, CSV/TSV, DOCX theo bộ đọc dùng chung. Đã có màn hình sửa tên môn/giáo viên và tính lại lỗi, nhập định mức theo khối/môn hoặc giáo viên/lớp/môn, đối chiếu thiếu/thừa/chưa xác minh. Tệp đang kiểm tra và định mức lưu trong SQLite để tiếp tục sau khi đóng app. Không tự suy ra chương trình và ràng buộc từ bảng lịch; cần bổ sung trước khi xếp lại.

Luồng nhập online cho chọn bản hiện tại hoặc bản dự phòng của đúng bộ lịch thuộc tài khoản đã xác minh. Bản dự phòng được nhập thành bộ lịch mới trên máy. UI email/OTP/chọn bản được kiểm thử bằng phản hồi giả lập; không gửi email thật.

Đã thử nâng cấp APK 0.1 → 0.2 cùng chữ ký, giữ nguyên bộ lịch/revision, lịch sử và outbox; thử force-stop/mở lại giữ thêm tệp kiểm tra và định mức. Foreground service giữ lượt xếp khi xuống nền; bài thử xếp/áp dụng 900 tiết đã qua. Giới hạn tìm trên Android 150 giây mỗi lượt, tối đa 4 worker native. Chế độ xếp toàn bộ bỏ ghim có xác nhận riêng; chế độ xếp lại phần còn lại giữ ghim.

Đây vẫn là bản thử nghiệm. Chưa thử trên điện thoại ARM64 thật, dữ liệu trường thật, SMTP/backend đang vận hành hoặc kiểm thử tải PostgreSQL. Không coi tốc độ trên dữ liệu tổng hợp/máy giả lập là cam kết tốc độ trên điện thoại.

## Công nghệ và dữ liệu

- HTML/CSS/JavaScript được đóng gói trong APK, tải bằng `WebViewAssetLoader`. WebView không tải tài nguyên Internet và không mở trang ngoài trong ngữ cảnh có native bridge.
- Chaquopy 17.2, Python 3.13. Các nguồn Python được sao chép theo danh sách cho phép trong Gradle; không đóng gói `.env`, tài khoản, khóa API hoặc cấu hình PostgreSQL.
- SQLAlchemy dùng SQLite tạm để chạy lại các quy tắc dùng chung. SQLite bền vững lưu bản chụp project, lịch sử và lượt gửi chờ, theo giao dịch; chỉ có một nguồn dữ liệu chính.
- Các thay đổi lưu có phiên bản; kết quả xếp hoặc xem trước không áp dụng nếu dữ liệu nguồn đã đổi. Bản dự phòng giữ đến khi xóa vĩnh viễn bộ lịch.
- Định dạng trao đổi allowlist `vn.smarttkb.project`, phiên bản 1; kiểm tra cột, kiểu dữ liệu, tham chiếu và dung lượng. Mọi ID được cấp lại khi ghi vào database online.
- Tệp sao lưu không chứa mã OTP, quyền chuyển dữ liệu, tài khoản hoặc dữ liệu outbox. Gỡ ứng dụng sẽ xóa dữ liệu nội bộ; cần xuất tệp sao lưu ra ngoài trước.

## Nhập và đồng bộ có xác minh email

Backend phải được cập nhật cùng thay đổi này, khởi động lại để bootstrap tạo `offline_transfer_challenges`, `offline_transfer_backups`, `offline_transfer_receipts`. Giữ cấu hình SMTP/mail proxy hiện có.

API được mount tại `/api/offline-transfer`, dành cho native client. Không cấp cookie đăng nhập; từ chối Origin/cookie/Sec-Fetch-Site. Không bật CORS. Mỗi yêu cầu native có `X-SmartTKB-Transfer: 1`; header này chỉ phân biệt giao thức, quyền truy cập vẫn dựa trên xác minh email và token ngẫu nhiên.

1. `POST /challenge`: email, mục đích `download` hoặc `upload`, bí mật thiết bị riêng cho lượt này. Phản hồi giống nhau cho email tồn tại/không tồn tại. Mã 6 số, 10 phút; tối đa 5 lần sai; giới hạn gửi 1/phút, 6/giờ, 10/ngày/email và 20/15 phút/IP.
2. `POST /verify`: mã + challenge + bí mật thiết bị; cấp grant đúng mục đích có hạn 5 phút. Mã dùng một lần, thông tin tài khoản thay đổi làm quyền cũ mất hiệu lực.
3. `POST /projects`: chỉ liệt kê bộ lịch mà tài khoản đã xác minh là chủ sở hữu.
4. `POST /download`: chọn tối đa 10 bộ lịch; grant chỉ hoàn tất một yêu cầu, cho phép thử lại đúng yêu cầu đó. Có API `/backups` và trường `backup_id` để lấy bản trước khi thay thế; UI chọn bản dự phòng online chưa được bổ sung.
5. `POST /upload`: tạo bản mới hoặc thay thế đúng bộ lịch sở hữu. Thay thế yêu cầu fingerprint hiện hành, tạo bản dự phòng nguyên tử; nếu online đã đổi trả `409`. Không tự trộn hay ghi đè theo timestamp. Tài khoản phải có quyền quản trị, không tạo quyền trường học mới qua đồng bộ.

Mỗi lượt đồng bộ có `operation_id` bền vững. Dữ liệu, backup và biên nhận lưu cùng giao dịch. Khi phản hồi bị mất, app có thể thử lại; nếu grant hết hạn, xác minh email lại rồi thử lại **cùng operation và bản chụp**, không tạo bản trùng. Mã này không được dùng cho nội dung khác. Sửa tiếp trên điện thoại khi đang gửi không bị đánh dấu là đã đồng bộ nhầm.

## Build

Yêu cầu: Android SDK platform 35, build-tools 35.0.0, JDK phù hợp Gradle 8.9 (CI dùng JDK 17), Python 3.13 và kết nối để tải phụ thuộc ở lần build đầu. Không cần Node.js trên Windows. Không cần Android Studio hoặc emulator để tạo APK.

Từ thư mục `android-webview`, dùng Gradle 8.9 hoặc wrapper:

```powershell
.\gradlew.bat :offline:assembleDebug :offline:lintDebug
```

Máy chủ chuyển dữ liệu mặc định là `https://teacher-timetable-lam.onrender.com`, theo địa chỉ chủ dự án cung cấp. Có thể đổi bằng biến môi trường `APP_BASE_URL` hoặc `-PAPP_BASE_URL=https://...`. Việc có URL không làm app tự tải dữ liệu khi mở; chỉ nút nhập/đồng bộ mới gọi mạng. Không đặt secret SMTP/API vào APK. `local.properties` trỏ đến SDK cục bộ; không commit tệp này. Nếu cần chỉ rõ Python build trên Windows, truyền `-PBUILD_PYTHON=<đường-dẫn-python.exe>`; đây là Python 3.13 đã có của dự án.

APK build tại `offline/build/outputs/apk/debug/offline-debug.apk`. Bản bàn giao mới là `artifacts/android/Smart-TKB-Offline-0.2-preview.apk` ở gốc dự án, cùng APK kiểm thử, ảnh giao diện, kết quả native và báo cáo `verification-v0.2.json`. APK 0.1 cũ được giữ để tái hiện bài nâng cấp. `artifacts/android/` được bỏ qua trong Git. Bộ công cụ build, máy giả lập và cache tạm được dọn sau kiểm thử; thư viện native, checksum, nguồn và giấy phép của app được giữ lại.

Khóa ký debug được giữ riêng trong `artifacts/android/offline-debug-signing.keystore` để có thể cập nhật bản thử nghiệm đã cài mà không đổi chữ ký. Không đưa khóa vào Git. Khi build bản cập nhật cục bộ, truyền `-POFFLINE_DEBUG_KEYSTORE=<đường-dẫn-tệp-này>`. Đây là khóa debug, không thay thế quy trình khóa ký phát hành.

Workflow `.github/workflows/build-offline-apk.yml` đã cấu hình JDK 17, Python 3.13, SDK 35, build app, APK kiểm thử và lint riêng module offline. Build/lint đã chạy tại máy trong phiên làm việc này; workflow GitHub Actions chưa được chạy từ đây. Bản debug dùng để thử nghiệm; trước phát hành cần quy trình khóa ký phát hành.

## Kiểm thử và việc còn lại

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -m compileall -q app
```

Kiểm thử server dùng database SQLite tạm và ASGI cục bộ, mail giả lập; không chạm database vận hành và không gửi mail thật. Import toàn bộ `app.main` cũng đã qua với cấu hình giả, không kết nối database. Chưa kiểm thử tranh chấp giữa các worker trên PostgreSQL thật, SMTP thật hoặc mạng điện thoại. Kiểm tra HTTPS chỉ đọc tại máy chủ chủ dự án cung cấp cho thấy API mới chưa được triển khai lúc kiểm tra (HTTP 404); cần cập nhật backend trước khi thử nhập/đồng bộ thật.

Trước nghiệm thu bản phát hành: chủ dự án tự triển khai backend mới, thử nhập/đồng bộ với SMTP thật và mạng gián đoạn, kiểm thử PostgreSQL đồng thời, dùng bộ lịch trường thật và điện thoại ARM64, mở tệp bằng ứng dụng khác trên máy thật, chọn/quản lý khóa ký phát hành. Không commit, push hoặc deploy trong lượt triển khai này theo lựa chọn của chủ dự án.
