# CP-SAT trên Android

Ứng dụng dùng OR-Tools **9.12.4544**, cùng phiên bản backend. Python dựng
`CpModelProto` chính thức qua `app/offline/cpsat.py`; C++ `SolveCpModel` giải
ngay trên máy qua JNI. Adapter chỉ hỗ trợ API mà bộ xếp hiện dùng. Không chứa
Python bindings giả của OR-Tools. Các protobuf được đặt trong descriptor pool
riêng để kiểm thử cùng thư viện OR-Tools trên desktop.

Hai ABI: **arm64-v8a**, **x86_64**; Android 7/API 24 trở lên. C++ và các thư viện
phụ thuộc được liên kết tĩnh vào `libsmarttkb_cpsat.so`, ẩn symbol và căn trang
16 KiB. JNI chỉ trao đổi protobuf dạng bytes. Số worker native giới hạn 4 để
giảm dùng RAM. Tín hiệu hủy đi vào `TimeLimit` của CP-SAT.

Lượt xếp do người dùng bắt đầu được giữ bởi foreground `shortService`; tối đa
150 giây, có wake lock hết hạn và xử lý timeout. Kết quả chỉ ghi vào bộ lịch khi
người dùng bấm Áp dụng. Buộc dừng tiến trình làm mất phương án chưa áp dụng;
lịch đã lưu, lịch sử, lượt đồng bộ chờ, tệp kiểm tra và định mức nằm trong SQLite.

## Dựng lại thư viện trên Windows

Các script chỉ tải công cụ vào `tmp/android-native-build`, không cài Python,
Java, SDK hay Node lên hệ thống. Cần Python của `.venv`, Git và quyền tải mạng.
Mọi patch áp dụng lên dependency là patch kèm mã nguồn OR-Tools; thay đổi bổ
sung chỉ chọn host protoc và liên kết tĩnh trong CMake, không sửa bộ giải C++.

```powershell
.\.venv\Scripts\python.exe scripts/android/provision_tools.py
.\.venv\Scripts\python.exe scripts/android/provision_native_deps.py
powershell -NoProfile -File scripts/android/build_native.ps1
```

Để giảm tải NDK cho đúng hai ABI/API đang dùng, có thể thay bước đầu bằng
`provision_tools.py --without-ndk`, rồi chạy `provision_ndk_subset.py` trước
`build_native.ps1`. Cách này đọc từng phần từ ZIP Google qua HTTPS, xác minh CRC
của từng entry và ghi SHA256 từng file; **không** xác minh hash toàn bộ ZIP.
Manifest provenance phân biệt rõ hai cách tải. `OR_TOOLS_PATCH=4544` được đặt
trong tiến trình build để phiên bản C++ khớp bản phát hành v9.12 đã chọn.

Script native giữ lại thư viện trong `src/main/jniLibs/<abi>/`, nguồn JNI/CMake,
bảng checksum và giấy phép để các lần build APK sau không cần tải NDK.
Không xóa các thư viện này khi dọn công cụ tạm.

Nếu cập nhật phiên bản OR-Tools, phải cập nhật cả nguồn native, host protoc,
protobuf runtime, schema và các kiểm thử đối chiếu. Tạo lại schema từ `.venv`
có OR-Tools đúng phiên bản bằng `scripts/android/vendor_proto.py`.

## Kiểm thử

`tests/test_offline_cpsat.py` giải đúng protobuf do adapter tạo bằng OR-Tools
desktop: ràng buộc, objective, 900 tiết đơn và 288 tiết có ghim/tiết đôi.
Instrumentation Android kiểm tra thêm JNI thật, hủy, Excel, sửa nhận diện,
định mức và thao tác chọn bản dự phòng. Kết quả desktop không thay cho kết quả
Android; emulator x86_64 không thay cho điện thoại ARM64.

Không dùng tài khoản, email hay dữ liệu trường thật trong các kiểm thử này.
Backend nhập/đồng bộ vẫn cần được chủ dự án triển khai riêng.
