package com.mimiplay.asmr;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class MediaActionReceiver extends BroadcastReceiver {
    public static final String ACTION_PAUSE = "com.mimiplay.asmr.action.PAUSE";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent != null && ACTION_PAUSE.equals(intent.getAction())) {
            MainActivity.pauseFromNotification();
        }
    }
}
