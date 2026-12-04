package vn.smarttkb.offline;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import com.chaquo.python.Python;
import org.json.JSONObject;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.ScheduledFuture;

/** User-started, bounded local calculation. Saved schedules are applied explicitly. */
public final class SolverService extends Service {
    private final ScheduledExecutorService monitor = Executors.newSingleThreadScheduledExecutor();
    private PowerManager.WakeLock wakeLock;
    private volatile String job;
    private Notification notification;
    private ScheduledFuture<?> polling;

    @Override public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(
                    "solver", "Xếp thời khóa biểu", NotificationManager.IMPORTANCE_LOW));
        }
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, "solver") : new Notification.Builder(this);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, OfflineActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        notification = builder.setContentTitle("Đang xếp thời khóa biểu")
                .setContentText("Chạm để xem tiến độ hoặc hủy. Lịch đã lưu được giữ nguyên.")
                .setSmallIcon(R.drawable.ic_launcher).setContentIntent(open).setOngoing(true).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(19, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
        else startForeground(19, notification);
        wakeLock = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SmartTKB:solver");
        wakeLock.acquire(170000);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || !intent.hasExtra("job")) { stopSelf(); return START_NOT_STICKY; }
        job = intent.getStringExtra("job");
        final String currentJob = job;
        if (Build.VERSION.SDK_INT >= 34) startForeground(19, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
        else startForeground(19, notification);
        if (wakeLock.isHeld()) wakeLock.release();
        wakeLock.acquire(170000);
        if (polling != null) polling.cancel(false);
        polling = monitor.scheduleWithFixedDelay(() -> {
            try {
                String result = Python.getInstance().getModule("app.offline.runtime").callAttr("request",
                        "solver_status", new JSONObject().put("job_id", currentJob).toString()).toString();
                JSONObject response = new JSONObject(result);
                if (!response.optBoolean("ok") || !response.getJSONObject("data").getString("status").equals("running")) stopSelf(startId);
            } catch (Exception error) { stopSelf(startId); }
        }, 0, 1, TimeUnit.SECONDS);
        return START_NOT_STICKY;
    }

    private void timeout() {
        if (job != null) monitor.execute(() -> {
            try { Python.getInstance().getModule("app.offline.runtime").callAttr("request", "cancel_solver",
                    new JSONObject().put("job_id", job).toString()); } catch (Exception ignored) { }
        });
        stopSelf();
    }
    @Override public void onTimeout(int startId) { timeout(); }
    @Override public void onTimeout(int startId, int fgsType) { timeout(); }
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onDestroy() {
        monitor.shutdown();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
