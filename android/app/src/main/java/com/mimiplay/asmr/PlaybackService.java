package com.mimiplay.asmr;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.IBinder;

/**
 * Keeps the WebView process alive while audio is playing and exposes a single
 * "暂停" notification action. The WebView itself owns playback and subtitles.
 */
public class PlaybackService extends Service {
    public static final String ACTION_START = "com.mimiplay.asmr.action.START";
    public static final String EXTRA_TITLE = "title";
    private static final String CHANNEL_ID = "mimi_playback";
    private static final int NOTIFICATION_ID = 1001;

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "Mimi 播放", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("正在播放的 ASMR 音频");
            channel.setShowBadge(false);
            channel.enableVibration(false);
            channel.setSound(null, null);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String title = intent == null ? null : intent.getStringExtra(EXTRA_TITLE);
        if (title == null || title.isEmpty()) title = "ASMR 音频";
        startForeground(NOTIFICATION_ID, buildNotification(title));
        return START_NOT_STICKY;
    }

    private Notification buildNotification(String title) {
        Intent openIntent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open = PendingIntent.getActivity(this, 1, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent pauseIntent = new Intent(this, MediaActionReceiver.class)
                .setAction(MediaActionReceiver.ACTION_PAUSE);
        PendingIntent pause = PendingIntent.getBroadcast(this, 2, pauseIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Action pauseAction = new Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.ic_pause), "暂停", pause).build();

        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        builder.setSmallIcon(R.drawable.ic_stat_mimi)
                .setContentTitle("Mimi · 正在播放")
                .setContentText(title)
                .setContentIntent(open)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(pauseAction)
                .setStyle(new Notification.MediaStyle().setShowActionsInCompactView(0));
        return builder.build();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
