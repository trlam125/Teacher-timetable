# Smart TKB Vercel Mail Proxy

Backend trên Render gọi `POST /api/send-email` qua HTTPS. Vercel Function gửi
Gmail SMTP bằng Nodemailer và chờ gửi xong trước khi trả kết quả. Local/VPS
vẫn gửi SMTP trực tiếp như trước.

## 1. Triển khai trên Vercel

Import repository, tạo project riêng với **Root Directory** là
`vercel-mail-proxy`, **Framework Preset** là **Other**, Node.js **22.x**.
File `vercel.json` đã cấu hình thư mục tĩnh `public` và thời gian chạy function
tối đa 60 giây. Project này độc lập với `vercel-launcher`.

Trong **Settings → Environment Variables**, cấu hình các biến sau cho
**Production** trước khi deploy:

```env
MAIL_API_SECRET=<chuoi-bi-mat-dai>
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASSWORD=your-16-character-app-password
SMTP_FROM=your-email@gmail.com
SMTP_SSL=false
SMTP_STARTTLS=true
SMTP_TIMEOUT_SECONDS=30
EMAIL_FROM_NAME=Smart TKB
```

Gmail cần bật Xác minh 2 bước và dùng App Password. Không đưa secret thật vào
repository hoặc `vercel.json`. Có thể tạo secret bằng Python:

```text
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Sau khi deploy, endpoint là:

```text
https://<ten-project>.vercel.app/api/send-email
```

Dùng domain Production ổn định. Endpoint phải truy cập được từ Render mà không
cần đăng nhập Vercel; nếu Deployment Protection chặn domain này, điều chỉnh
bảo vệ cho domain Production. Function luôn kiểm tra `MAIL_API_SECRET`.
Sau khi đổi biến môi trường trên Vercel, redeploy để áp dụng.

## 2. Chuyển backend Render

Trong cấu hình Environment của dịch vụ Render, thay URL Netlify cũ bằng:

```env
MAIL_API_URL=https://<ten-project>.vercel.app/api/send-email
MAIL_API_SECRET=<cung-secret-tren-Vercel>
EMAIL_HTTP_TIMEOUT_SECONDS=65
```

`MAIL_API_SECRET` phải giống hệt trên Vercel và Render; có thể giữ secret hiện
tại khi di chuyển. Timeout HTTP 65 giây cho phép chờ function tối đa 60 giây.
Redeploy/khởi động lại backend sau khi đổi cấu hình.

## 3. Kiểm tra sau khi chuyển

- Truy cập `/api/send-email` bằng trình duyệt: nhận HTTP 405, `Allow: POST`.
- Gửi POST không có Bearer secret: nhận HTTP 401.
- Thử luồng gửi mã đăng ký hoặc đặt lại mật khẩu trên ứng dụng; kiểm tra thư
  nhận được và Function Logs trên Vercel.
- Khi xác nhận Vercel gửi mail thành công, có thể ngừng site Netlify cũ.

API giữ payload `{ "to", "subject", "text", "html" }` (`html` tùy chọn),
header `Authorization: Bearer <MAIL_API_SECRET>` và phản hồi thành công
`{ "ok": true, "messageId": "..." }`.

## 4. Kiểm thử mã

`npm test` chạy kiểm thử handler bằng SMTP giả lập, không gửi thư thật.
Trên Windows của dự án này, chỉ chạy Node.js/npm trong container
`codex-skill-env`: sao chép thư mục proxy vào một thư mục riêng trong
`/workspace`, rồi dùng `docker exec codex-skill-env` để chạy
`npm install --ignore-scripts` và `npm test` tại đó.

Tham khảo: [Node.js runtime](https://vercel.com/docs/functions/runtimes/node-js),
[gửi mail trên Vercel](https://vercel.com/kb/guide/sending-emails-from-an-application-on-vercel).
