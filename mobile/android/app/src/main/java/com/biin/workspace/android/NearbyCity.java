package com.biin.workspace.android;

import android.Manifest;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.function.Consumer;

/** One foreground fix. Only a city name can leave this class. */
final class NearbyCity {
    static final int REQUEST = 35;
    private final MainActivity host;
    private final LocationManager manager;
    private final Handler timer = new Handler(Looper.getMainLooper());
    private CancellationSignal cancellation;
    private LocationListener listener;
    private boolean requesting;
    private Consumer<String> result;
    private JSONArray places;

    NearbyCity(MainActivity host) {
        this.host = host;
        manager = host.getSystemService(LocationManager.class);
    }

    private boolean allowed() {
        return host.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    void request(JSONArray choices, boolean userAction, Consumer<String> callback) {
        cancel();
        places = choices;
        result = callback;
        if (places == null || places.length() == 0 || manager == null) {
            finish(null);
        } else if (!allowed() && userAction) {
            requesting = true;
            host.requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION}, REQUEST);
        } else read();
    }

    void permissionResult() {
        if (requesting) {
            requesting = false;
            read();
        }
    }

    private void read() {
        if (!allowed()) {
            finish(null);
            return;
        }
        try {
            String provider = LocationManager.NETWORK_PROVIDER;
            if (Build.VERSION.SDK_INT >= 31 && manager.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
                provider = LocationManager.FUSED_PROVIDER;
            }
            if (!manager.isProviderEnabled(provider)) {
                finish(null);
                return;
            }
            Location cached = manager.getLastKnownLocation(provider);
            if (recent(cached)) {
                finish(cached);
                return;
            }
            timer.postDelayed(() -> finish(null), 12000);
            if (Build.VERSION.SDK_INT >= 30) {
                CancellationSignal signal = cancellation = new CancellationSignal();
                manager.getCurrentLocation(provider, signal, host.getMainExecutor(), fix -> {
                    if (signal == cancellation) finish(fix);
                });
            } else {
                listener = new LocationListener() {
                    @Override public void onLocationChanged(Location fix) { if (this == listener) finish(fix); }
                    @Override public void onProviderDisabled(String name) { if (this == listener) finish(null); }
                    @Override public void onProviderEnabled(String name) {}
                    @Override public void onStatusChanged(String name, int status, Bundle extras) {}
                };
                manager.requestSingleUpdate(provider, listener, Looper.getMainLooper());
            }
        } catch (SecurityException | IllegalArgumentException | UnsupportedOperationException unavailable) {
            finish(null);
        }
    }

    private static boolean recent(Location fix) {
        if (fix == null) return false;
        long age = SystemClock.elapsedRealtimeNanos() - fix.getElapsedRealtimeNanos();
        return age >= 0 && age <= 300_000_000_000L && (!fix.hasAccuracy() || fix.getAccuracy() <= 35000);
    }

    static String nearest(Location fix, JSONArray candidates) {
        float[] distance = new float[1];
        float limit = 65000;
        String match = "";
        for (int i = 0; i < candidates.length(); i++) {
            JSONObject candidate = candidates.optJSONObject(i);
            if (candidate == null || candidate.optString("city").isEmpty()) continue;
            double lat = candidate.optDouble("lat"), lon = candidate.optDouble("lon");
            if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) continue;
            Location.distanceBetween(fix.getLatitude(), fix.getLongitude(), lat, lon, distance);
            if (distance[0] <= limit) {
                limit = distance[0];
                match = candidate.optString("city");
            }
        }
        return match;
    }

    private void finish(Location fix) {
        Consumer<String> callback = result;
        String city = allowed() && recent(fix) && places != null ? nearest(fix, places) : "";
        cancel();
        if (callback != null) callback.accept(city);
    }

    void cancel() {
        requesting = false;
        result = null;
        places = null;
        timer.removeCallbacksAndMessages(null);
        if (cancellation != null) {
            cancellation.cancel();
            cancellation = null;
        }
        if (listener != null) {
            try { manager.removeUpdates(listener); }
            catch (SecurityException ignored) { /* permission revoked */ }
            listener = null;
        }
    }
}
