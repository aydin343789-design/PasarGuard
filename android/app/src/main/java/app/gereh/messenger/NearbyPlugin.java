package app.gereh.messenger;

import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.nearby.Nearby;
import com.google.android.gms.nearby.connection.AdvertisingOptions;
import com.google.android.gms.nearby.connection.ConnectionInfo;
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback;
import com.google.android.gms.nearby.connection.ConnectionResolution;
import com.google.android.gms.nearby.connection.ConnectionsClient;
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo;
import com.google.android.gms.nearby.connection.DiscoveryOptions;
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback;
import com.google.android.gms.nearby.connection.Payload;
import com.google.android.gms.nearby.connection.PayloadCallback;
import com.google.android.gms.nearby.connection.PayloadTransferUpdate;
import com.google.android.gms.nearby.connection.Strategy;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * لینک نزدیک بدون اینترنت و بدون سرور: بلوتوث / Wi‑Fi Direct از طریق Nearby Connections.
 * هر دو طرف هم تبلیغ می‌کنند و هم جست‌وجو؛ اتصال خودکار پذیرفته می‌شود چون محتوا خودش رمزشده/امضاشده است.
 */
@CapacitorPlugin(
    name = "Nearby",
    permissions = {
        @Permission(alias = "legacy", strings = { "android.permission.ACCESS_FINE_LOCATION" }),
        @Permission(alias = "bt12", strings = {
            "android.permission.BLUETOOTH_SCAN",
            "android.permission.BLUETOOTH_ADVERTISE",
            "android.permission.BLUETOOTH_CONNECT",
            "android.permission.ACCESS_FINE_LOCATION"
        }),
        @Permission(alias = "bt13", strings = {
            "android.permission.BLUETOOTH_SCAN",
            "android.permission.BLUETOOTH_ADVERTISE",
            "android.permission.BLUETOOTH_CONNECT",
            "android.permission.NEARBY_WIFI_DEVICES"
        })
    }
)
public class NearbyPlugin extends Plugin {
    private static final String SERVICE_ID = "app.gereh.messenger.nearby";

    private ConnectionsClient client;
    private String nick = "";
    private boolean running = false;
    private final Set<String> connected = ConcurrentHashMap.newKeySet();
    private final Set<String> requested = ConcurrentHashMap.newKeySet();
    private final Map<String, String> discovered = new ConcurrentHashMap<>();
    private final Handler main = new Handler(Looper.getMainLooper());

    private String permissionAlias() {
        if (Build.VERSION.SDK_INT >= 33) return "bt13";
        if (Build.VERSION.SDK_INT >= 31) return "bt12";
        return "legacy";
    }

    private void result(PluginCall call, boolean ok, String reason) {
        JSObject r = new JSObject();
        r.put("ok", ok);
        if (reason != null) r.put("reason", reason);
        call.resolve(r);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext()) != ConnectionResult.SUCCESS) {
            result(call, false, "no-play-services");
            return;
        }
        if (getPermissionState(permissionAlias()) != PermissionState.GRANTED) {
            requestPermissionForAlias(permissionAlias(), call, "permsResult");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void permsResult(PluginCall call) {
        if (getPermissionState(permissionAlias()) == PermissionState.GRANTED) begin(call);
        else result(call, false, "permission-denied");
    }

    private synchronized void begin(final PluginCall call) {
        if (running) {
            result(call, true, null);
            return;
        }
        client = Nearby.getConnectionsClient(getContext());
        byte[] rnd = new byte[4];
        new SecureRandom().nextBytes(rnd);
        StringBuilder sb = new StringBuilder();
        for (byte b : rnd) sb.append(String.format("%02x", b));
        nick = sb.toString(); // نام تصادفی؛ به هویت شما وصل نیست

        AdvertisingOptions ao = new AdvertisingOptions.Builder().setStrategy(Strategy.P2P_CLUSTER).build();
        final DiscoveryOptions dopts = new DiscoveryOptions.Builder().setStrategy(Strategy.P2P_CLUSTER).build();

        client.startAdvertising(nick, SERVICE_ID, lifecycle, ao)
            .addOnSuccessListener(v -> client.startDiscovery(SERVICE_ID, discovery, dopts)
                .addOnSuccessListener(v2 -> {
                    running = true;
                    result(call, true, null);
                })
                .addOnFailureListener(e -> result(call, false, "discovery:" + e.getMessage())))
            .addOnFailureListener(e -> result(call, false, "advertise:" + e.getMessage()));
    }

    private void emitPeers() {
        JSObject o = new JSObject();
        o.put("count", connected.size());
        notifyListeners("peers", o);
    }

    private void tryRequest(final String id) {
        if (client == null || connected.contains(id) || requested.contains(id)) return;
        requested.add(id);
        client.requestConnection(nick, id, lifecycle).addOnFailureListener(e -> requested.remove(id));
    }

    private final ConnectionLifecycleCallback lifecycle = new ConnectionLifecycleCallback() {
        @Override
        public void onConnectionInitiated(String id, ConnectionInfo info) {
            if (client != null) client.acceptConnection(id, payloads);
        }

        @Override
        public void onConnectionResult(String id, ConnectionResolution result) {
            requested.remove(id);
            if (result.getStatus().isSuccess()) {
                connected.add(id);
                emitPeers();
            }
        }

        @Override
        public void onDisconnected(String id) {
            connected.remove(id);
            requested.remove(id);
            emitPeers();
        }
    };

    private final EndpointDiscoveryCallback discovery = new EndpointDiscoveryCallback() {
        @Override
        public void onEndpointFound(final String id, DiscoveredEndpointInfo info) {
            final String theirNick = info.getEndpointName();
            discovered.put(id, theirNick);
            if (nick.compareTo(theirNick) < 0) {
                tryRequest(id); // نام کوچک‌تر شروع می‌کند تا دو طرف هم‌زمان درخواست ندهند
            } else {
                // اگر طرف مقابل ما را پیدا نکرد، بعد از چند ثانیه خودمان اقدام می‌کنیم
                main.postDelayed(() -> {
                    if (discovered.containsKey(id)) tryRequest(id);
                }, 6000);
            }
        }

        @Override
        public void onEndpointLost(String id) {
            discovered.remove(id);
            requested.remove(id);
        }
    };

    private final PayloadCallback payloads = new PayloadCallback() {
        @Override
        public void onPayloadReceived(String id, Payload payload) {
            if (payload.getType() != Payload.Type.BYTES) return;
            byte[] b = payload.asBytes();
            if (b == null) return;
            JSObject o = new JSObject();
            o.put("data", new String(b, StandardCharsets.UTF_8));
            notifyListeners("frame", o);
        }

        @Override
        public void onPayloadTransferUpdate(String id, PayloadTransferUpdate update) { }
    };

    @PluginMethod
    public void send(PluginCall call) {
        String data = call.getString("data");
        if (data == null || client == null || connected.isEmpty()) {
            call.resolve();
            return;
        }
        byte[] b = data.getBytes(StandardCharsets.UTF_8);
        if (b.length > ConnectionsClient.MAX_BYTES_DATA_SIZE) {
            call.reject("too-large");
            return;
        }
        client.sendPayload(new ArrayList<>(connected), Payload.fromBytes(b));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        shutdown();
        call.resolve();
    }

    private synchronized void shutdown() {
        if (client != null) {
            client.stopAdvertising();
            client.stopDiscovery();
            client.stopAllEndpoints();
        }
        connected.clear();
        requested.clear();
        discovered.clear();
        running = false;
    }

    @Override
    protected void handleOnDestroy() {
        shutdown();
        super.handleOnDestroy();
    }
}
