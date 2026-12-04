# Smart TKB

Smart TKB là ứng dụng web hỗ trợ tạo, quản lý và xem thời khóa biểu cho nhà trường.

## Tính năng chính

- Quản lý môn học, giáo viên, lớp và phân công giảng dạy.
- Thùng rác cho bộ thời khóa biểu: giữ nguyên dữ liệu vô thời hạn, không tự động dọn; có thể khôi phục, xóa từng mục hoặc làm rỗng thùng rác khi cần.
- Chỉnh sửa sau xếp lịch: xem trước ảnh hưởng, giữ các tiết hợp lệ, đưa tiết xung đột về kho và lưu bản dự phòng để hoàn tác.
- Xếp thời khóa biểu tự động theo các ràng buộc.
- Chế độ môn **Tối đa 2 tiết/buổi (liền nhau)**: mỗi môn trong một lớp chỉ được 1 tiết hoặc 2 tiết liền nhau trong buổi, không được có tiết thứ 3. Hai tiết cách nhau và mẫu 2 tiết – ngắt 1 tiết – 2 tiết đều không hợp lệ. Sáng/chiều và các ngày tính riêng. Chọn chế độ trong chương trình khối hoặc phân công; áp dụng cho xếp tự động, ghim, chỉnh lịch thủ công và kiểm tra lịch. Mã chế độ lưu trong dữ liệu vẫn là `max_two_consecutive`; lịch cũ được kiểm tra lại theo quy tắc mới khi xếp/chỉnh sửa, các tiết ghim xung đột cần được xử lý trước.
- Lượt xếp đầu ưu tiên xếp đủ tiết, sau đó tối ưu phân bố môn theo ngày, tiết đôi ưu tiên và khoảng trống của giáo viên. Nếu chưa tìm được lịch đầy đủ, hệ thống giữ phương án xếp được nhiều tiết nhất đã tìm thấy; có thể thử xếp lại phần không cố định ở bước cuối.
- Điều chỉnh thời khóa biểu thủ công bằng cách bấm/chạm chọn tiết rồi chọn ô đích hoặc khay.
- Xem lịch theo lớp hoặc giáo viên.
- Quản lý tài khoản Admin và giáo viên.
- Giáo viên có thể xem lịch và gửi nguyện vọng.
- Chia sẻ thời khóa biểu qua liên kết yêu cầu đăng nhập tài khoản; hỗ trợ xuất Excel.
- Xuất Excel theo phôi mẫu: mỗi lớp có hai cột môn–giáo viên, ẩn đường ngăn giữa hai cột; tiêu đề gộp ghi tên lớp và giáo viên chủ nhiệm (ví dụ `6A1 - Quế`, ưu tiên tên ngắn của giáo viên). Dùng Times New Roman; khung và hàng tiết dùng viền đen nét liền mảnh. Danh sách GV nghỉ ở sheet riêng. File tải về dùng định dạng `.xlsx`.
- Hỗ trợ kiểm tra dữ liệu và trợ lý AI.
- **Nhật ký sự cố hệ thống** trong trang quản lý tài khoản dành cho super admin: xem chung sự cố trợ lý AI và các lần xếp lịch bị lỗi, bị từ chối hoặc còn thiếu tiết. Log ghi project, tài khoản, thời gian và chi tiết tìm kiếm; giữ tối đa 500 sự cố, hiển thị 100 mục mới nhất. Lịch sử AI cũ vẫn được giữ. Mục Chẩn đoán bộ xếp riêng đã được bỏ.
- Import kiểm tra TKB nhận bảng Excel/Word mỗi lớp có cặp cột môn–giáo viên và tiêu đề lớp gộp ô; bỏ qua sheet thống kê “GV không có tiết dạy”. Có thể import lại file Excel do ứng dụng xuất ra; các dòng môn/giáo viên tương ứng trong cùng ô được giữ riêng để phát hiện trùng lớp. Tên giáo viên khác dấu được tính định mức riêng.
- Hỗ trợ cột lớp gộp ô trong `.xls` và cách đánh số tiết xuyên ngày khi các nhãn buổi xác định được ranh giới. Thứ/buổi/tiết sai được báo lỗi, không tự làm tròn hoặc đổi sang ô khác. Kết quả AI cũ được bỏ qua sau khi đổi tệp hay sửa tên môn/giáo viên.
- Kiểm tra TKB từ tệp hoạt động độc lập: kiểm tra trùng lớp, giáo viên, phòng; đối chiếu số tiết theo định mức người dùng nhập. Tệp không chứa ràng buộc của project nên chức năng này chưa tự kiểm tra tiết tránh, tiết ghim hay chế độ tối đa 2 tiết/buổi của project.

## Chỉnh sửa sau khi đã xếp lịch

Trong workspace, bật **Chỉnh sửa sau xếp lịch**, sửa phân công/dữ liệu/ràng buộc rồi xem danh sách ảnh hưởng trước khi **Áp dụng thay đổi**. Có thể đổi giáo viên, chỉnh số tiết theo chương trình khối, đổi khối của lớp và xử lý phân công liên quan khi bỏ môn dạy hoặc xóa dữ liệu.

Công tắc được lưu theo từng bộ thời khóa biểu, mặc định tắt. Khi tắt, các thay đổi tác động đến tiết đã xếp hoặc đã ghim sẽ bị chặn. Đổi tên, thêm tiết tránh ở ô trống và điều chỉnh phần chưa xếp vẫn lưu được nếu hợp lệ. Nếu gặp khóa trong hộp thoại, chọn **Đến công tắc chỉnh sửa** để giữ bản nháp trong lúc bật chế độ. Các thao tác chỉnh tiết trực tiếp, xếp lịch và hoàn tác có luồng riêng.

Tiết ghim/cố định được bảo vệ; cần bỏ cố định trước nếu thay đổi xung đột với các tiết đó. Tiết còn cần dạy được đưa về Kho tiết chưa xếp; tiết dư do giảm nhu cầu hoặc xóa phân công được tính riêng. Không tự chạy lại bộ xếp lịch.

Mở **Lịch sử & sao lưu** để hoàn tác lần thay đổi gần nhất khi project chưa có thay đổi tiếp. Bản dự phòng được giữ đến khi xóa vĩnh viễn project. Bản xem trước có hiệu lực 15 phút và phải tính lại nếu dữ liệu thay đổi. Chức năng này chưa thay đổi số ngày/buổi/tiết của toàn project.

Khởi động lại ứng dụng sau khi cập nhật để tự tạo bảng lưu trạng thái công tắc, bảng lưu bản dự phòng và nâng cấp cột thông báo. GitHub Actions kiểm tra cú pháp Python và JavaScript trên mỗi lần push hoặc pull request.

## Công nghệ

Bản Android offline **0.2-preview** nằm trong module `android-webview/offline`, có CP-SAT chạy trên máy, sửa/đối chiếu tệp theo định mức và chọn bản dự phòng khi nhập online. Xem [trạng thái, APK, cách build và phạm vi kiểm thử](android-webview/offline/README.md). Nhập/đồng bộ xác minh email mỗi lượt; app offline không yêu cầu đăng nhập. Backend được giữ để chủ dự án tự triển khai.

- **Backend:** FastAPI, SQLAlchemy
- **Database:** PostgreSQL
- **Frontend:** HTML, CSS, JavaScript, Jinja2
- **Server:** Uvicorn

## Cấu hình gửi mail

Trên Render, backend gọi Vercel Mail Proxy qua HTTPS để gửi Gmail SMTP.
Deploy thư mục `vercel-mail-proxy` thành project Vercel riêng, cấu hình SMTP và
`MAIL_API_SECRET`, rồi đặt `MAIL_API_URL` trên Render thành
`https://<ten-project>.vercel.app/api/send-email` với cùng secret.
Xem [hướng dẫn triển khai và chuyển từ Netlify](vercel-mail-proxy/README.md).
Local/VPS vẫn dùng SMTP trực tiếp theo `.env.example`.

## Cấu hình trợ lý AI

Chatbot và chức năng **Phân tích bằng AI** dùng chung khóa NVIDIA API ở backend.
Thêm `NVIDIA_API_KEY` vào `.env` hoặc biến môi trường của máy chủ, rồi khởi động
lại backend. [Tạo khóa trên NVIDIA Build](https://build.nvidia.com/settings/api-keys)

Mô hình mặc định là `google/gemma-4-31b-it` trên endpoint miễn phí của NVIDIA.
Có thể đổi qua `NVIDIA_MODEL`. [Gemma 4 31B trên NVIDIA Build](https://build.nvidia.com/google/gemma-4-31b-it/build)

## Cấu trúc và kiểm tra mã

- `app/routers/`: xử lý các trang và yêu cầu từ giao diện.
- `app/services/`: nghiệp vụ tài khoản, dữ liệu và chỉnh sửa lịch.
- `app/scheduling/`: ràng buộc và bộ xếp thời khóa biểu.
- `app/schedule_audit/`: đọc tệp và kiểm tra thời khóa biểu.
- `app/templates/`, `app/static/`: giao diện, JavaScript và CSS.

Kiểm tra cú pháp Python bằng lệnh đang dùng trên GitHub Actions:

```text
python -m compileall -q app
```

Kiểm tra cú pháp một tệp JavaScript (Node.js 22+):

```text
node --check app/static/app-entities.js
```

Bộ giải gộp các tiết đơn có cùng tập vị trí hợp lệ theo phân công để giảm số
hoán vị phải tìm kiếm. Ràng buộc tránh tiết, khóa khối/lớp, trùng giáo viên/lớp
và tối đa tiết liên tiếp vẫn được giữ nguyên. Tiết đôi bắt buộc, cụm ghim và
mẫu có điểm neo tiếp tục dùng mô hình theo cụm. Khi lịch đang thiếu tiết nhưng
không còn vị trí trống hợp lệ, cần dùng bước xếp lại các tiết không cố định.

Khởi tạo DB chạy khi ứng dụng bắt đầu phục vụ, thay vì khi import mô-đun.

### Kiểm tra tương thích viền Excel

Hai nút xuất Excel trong workspace cùng tải từ `/projects/{id}/export.xlsx`; đường dẫn `.csv` cũ chuyển hướng về đây. Backend tạo hai sheet **Thời khóa biểu** và **GV nghỉ** bằng openpyxl.

openpyxl 3.1.5 ghi các định nghĩa viền nhưng không xuất `applyBorder` trong `cellXfs` của `xl/styles.xml`. Theo file đã được đối chiếu trên máy gặp lỗi, thêm `applyBorder="1"` giúp Excel hiển thị lại viền. `serialize_timetable_workbook()` áp dụng bước tương thích này sau khi lưu workbook, qua helper `services/excel_compat.py`. Helper chỉ bật cờ cho style tham chiếu viền thực sự có cạnh được định dạng; giữ nguyên ID, nét liền/chấm và các thành phần khác của file. ZIP/XML lỗi sẽ làm xuất file thất bại, thay vì tải xuống file không hợp lệ.

Sau khi triển khai, xuất **file mới** rồi mở cùng file trên máy đang hiển thị đúng và máy từng mất viền. Tắt Gridlines, kiểm tra ở Normal/Zoom 100%, Format Cells → Border, Print Preview và Save As rồi mở lại.

## Yêu cầu

- Python 3.11+
- PostgreSQL
- pip

## Cài đặt

```bash
python -m venv .venv
```

Kích hoạt môi trường ảo trên Windows:

```powershell
.\.venv\Scripts\Activate.ps1
```

Cài thư viện:

```bash
pip install -r requirements.txt
```

## Chạy ứng dụng

Có thể chạy nhanh bằng:

```text
run-local.bat
```

Hoặc chạy trực tiếp:

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Sau đó truy cập:

```text
http://127.0.0.1:8000
```

## Tài khoản

### Thiết bị và phiên đăng nhập

- Không giới hạn số trình duyệt/thiết bị từng đăng nhập; mỗi tài khoản có tối đa **2 phiên thiết bị còn hiệu lực cùng lúc**, áp dụng cả super admin, admin, giáo viên và đăng nhập Google.
- Máy mới đăng nhập thành công ngay sau khi xác thực tài khoản, **không nhập OTP thiết bị**. Cảnh báo đầu tiên được gửi ngay; các lượt tiếp theo gộp vào một thư chờ, cách thư trước ít nhất **15 phút**, tối đa **10 thư cảnh báo/tài khoản/ngày theo giờ Việt Nam**. Khi đủ 10 thư, phần còn lại gộp và gửi từ ngày sau, kể cả không có lần đăng nhập mới. Mỗi lượt đăng nhập từ máy mới vẫn có bản ghi riêng trong `login_alert_events`; gộp thư hoặc dọn thư đã gửi không xóa lịch sử này. Hạn mức chỉ dành cho cảnh báo, độc lập với mã mở lại đăng nhập, đăng ký và đổi email; không chặn đăng nhập hoặc thay đổi giới hạn 2 máy hoạt động.
- Email cảnh báo và sự kiện được lưu cùng giao dịch đăng nhập. Gửi lỗi sẽ thử lại sau 30 giây, 1 phút, 2 phút… tối đa cách nhau 1 giờ; vẫn dùng cùng thư và không dùng thêm lượt trong ngày. Mỗi thư mới giữ một lượt ngay trước lần gửi đầu, để các worker không cùng vượt hạn mức; nếu thử lại sang ngày khác thì thư đó giữ một lượt của ngày mới. Một tài khoản có tối đa một thư đang gửi/thử lại và một thư tổng hợp chờ; nội dung thư đang gửi không bị sửa, nên lượt đăng nhập phát sinh trong lúc gửi sẽ nằm trong thư tiếp theo. Hạn mức và thư chờ giữ qua lần khởi động lại. Nếu bên nhận đã chấp nhận thư nhưng tiến trình dừng trước khi lưu kết quả, lần thử lại có thể tạo thư trùng. Không thể bảo đảm thư vào hộp thư đến nếu nhà cung cấp từ chối/lọc thư. Thư đã gửi được dọn sau 7 ngày; thư chưa gửi không tự mất. Cần giữ cấu hình SMTP/mail proxy.
- Sau nhiều lần đăng nhập sai, người nhập đúng email và mật khẩu có thể nhận mã qua email để mở lại đăng nhập. Mã có hạn 10 phút, tối đa 5 lần sai trong một lượt xác nhận, gửi lại sau 60 giây và giới hạn số lần gửi. Biết email nhưng không biết mật khẩu không đủ để gửi mã hoặc dùng hết lượt gửi của người khác. Xác nhận đúng xóa giới hạn theo email/IP và cấp một lượt thử mật khẩu có hạn 5 phút, gắn với trình duyệt, dùng một lần; lượt này vẫn dùng được nếu email lại bị người khác cố tình chặn. Mã không tự tạo phiên đăng nhập, không thay thế mật khẩu và hết hiệu lực khi thông tin bảo mật thay đổi.
- Super admin được đổi thông tin của admin/giáo viên. Khi super admin đổi email của tài khoản cấp thấp hơn, mã được gửi tới **email hiện tại của super admin**, kèm tên tài khoản và email mới cần đồng ý; không yêu cầu mã tại email của người được sửa hoặc email mới. Tự đổi email và luồng admin thường vẫn xác nhận tại email mới. Đổi quyền hoặc thông tin bảo mật làm yêu cầu cũ không còn hợp lệ. Ô mã hỗ trợ dán cả 6 số, kể cả có khoảng trắng hoặc dấu gạch nối.
- Khi đã có 2 phiên còn hiệu lực, đăng nhập tiếp sẽ thu hồi phiên của thiết bị ít hoạt động gần đây nhất. Máy đã đăng xuất hoặc hết phiên không chiếm chỗ. Khóa hàng tài khoản bảo vệ giới hạn khi nhiều máy đăng nhập cùng lúc; thiết bị đã nhớ vẫn được giữ để nhận diện lần đăng nhập sau.
- Nhận diện bằng cookie bảo mật của trình duyệt, không dựa vào địa chỉ IP. Trình duyệt khác, chế độ riêng tư hoặc xóa cookie được xem là máy mới. Hai thiết bị có thể dùng chung một địa chỉ mạng.
- Đăng xuất thu hồi phiên hiện tại ở máy chủ, giữ thiết bị đã nhớ để lần sau chỉ cần nhập thông tin đăng nhập. Đổi email hoặc mật khẩu thu hồi các phiên và liên kết reset cũ. Phiên bị thu hồi không qua được kiểm tra HTTP và kiểm tra phiên ở sự kiện WebSocket.
- Khi cập nhật phiên bản này, **khởi động lại backend** để bootstrap tạo `login_unlock_verifications`, `email_delivery_jobs`, `login_alert_delivery_states`, `login_alert_events`; bổ sung `quota_day` cho thư đã có và thêm thông tin người xác nhận vào `email_change_verifications`. Thư chờ từ bản trước vẫn chịu hạn mức mới. Yêu cầu đổi email đang dở từ bản cũ cần thực hiện lại. Phiên thiết bị hiện có được giữ; quy tắc tối đa 2 phiên được áp dụng ở lần đăng nhập tiếp theo. Trang OTP thiết bị cũ chuyển về đăng nhập và không cấp phiên từ mã/challenge cũ. Dữ liệu TKB được giữ nguyên.
- Kiểm thử đồng thời dùng PostgreSQL tạm trong CI, tách khỏi database ứng dụng. Không cấu hình `AUTH_TEST_DATABASE_URL` trỏ tới dữ liệu vận hành.
- Lỗi CSRF/nguồn biểu mẫu được thông báo là yêu cầu mở lại biểu mẫu, tách khỏi lỗi thiếu quyền truy cập. Không bỏ kiểm tra CSRF hoặc mở rộng quyền tài khoản khi gặp lỗi này.
- Các yêu cầu thay đổi dữ liệu (POST/PUT/PATCH/DELETE) yêu cầu CSRF token gắn với trình duyệt, áp dụng cả form, upload và JSON API. Giao diện gửi token tự động; API client riêng phải lấy token từ trang và gửi `X-CSRF-Token` cùng cookie. WebSocket yêu cầu Origin của website. Cần cấu hình `APP_BASE_URL` đúng origin công khai khi dùng reverse proxy.

### Giới hạn tệp tải lên

- Bộ đọc PDF dùng `pypdf==7.1.0`, theo [bản phát hành trên PyPI](https://pypi.org/project/pypdf/7.1.0/). Cập nhật dependencies rồi khởi động lại backend để dùng phiên bản mới.
- Trước khi nạp XLSX/XLSM, kiểm tra dữ liệu giải nén (80 MiB cho kiểm tra TKB; 30 MiB cho Excel chatbot), tối đa 2.048 thành phần ZIP, mỗi thành phần 16 MiB. Phần XML được nhận diện theo nội dung, kể cả khi đổi tên hoặc đuôi file nội bộ.
- Giới hạn cứng: 20 sheet, 5.000 hàng/sheet, 512 cột và tổng 500.000 ô; có thêm giới hạn độ sâu/node XML, shared strings, styles và lượng văn bản. Bảng quá lớn hoặc chỉ định dạng tới hàng/cột rất xa cũng có thể bị từ chối. Chatbot vẫn lấy tối đa 5 sheet, 1.000 hàng và 50 cột theo luồng cũ.
- Giới hạn ký tự sau khi giải tham chiếu shared strings được tính chung qua các sheet. XLS/CSV cũng có giới hạn đầu ra; mỗi worker chỉ chạy đồng thời 2 tác vụ đọc tài liệu.
- Đây là các giới hạn ở tầng ứng dụng, không thay thế quota RAM/CPU của worker và kiểm thử tải trong môi trường triển khai.

Hệ thống hỗ trợ hai nhóm người dùng chính:

- **Admin:** quản lý dữ liệu và thời khóa biểu.
- **Giáo viên:** xem thời khóa biểu và gửi nguyện vọng.
