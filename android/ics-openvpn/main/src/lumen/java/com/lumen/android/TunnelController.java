package com.lumen.android;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.IBinder;
import android.os.RemoteException;

import de.blinkt.openvpn.core.IOpenVPNServiceInternal;
import de.blinkt.openvpn.core.OpenVPNService;
import de.blinkt.openvpn.core.ProfileManager;
import de.blinkt.openvpn.core.VPNLaunchHelper;
import de.blinkt.openvpn.core.VpnStatus;
import de.blinkt.openvpn.VpnProfile;

/** Small lifecycle bridge between the Lumen UI and the upstream OpenVPN service. */
public final class TunnelController {
    public interface Listener {
        void onState(String state, String detail);
        void onBytes(long rx, long tx, long diffRx, long diffTx);
        void onLog(String message);
    }

    private final Context context;
    private final Listener listener;
    private IOpenVPNServiceInternal service;
    private boolean bound;
    private long connectedAt;
    private boolean userDisconnect;
    private String lastState = "";

    private final VpnStatus.StateListener stateListener;
    private final VpnStatus.ByteCountListener byteListener;
    private final VpnStatus.LogListener logListener;

    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            bound = true;
            service = IOpenVPNServiceInternal.Stub.asInterface(binder);
        }
        @Override public void onServiceDisconnected(ComponentName name) {
            bound = false;
            service = null;
        }
    };

    public TunnelController(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
        this.stateListener = new VpnStatus.StateListener() {
            @Override public void updateState(String state, String logmessage, int localizedResId, de.blinkt.openvpn.core.ConnectionStatus level, Intent intent) {
                String normalized;
                switch (level) {
                    case LEVEL_CONNECTED -> {
                        normalized = "connected";
                        if (connectedAt == 0) connectedAt = System.currentTimeMillis();
                        userDisconnect = false;
                    }
                    case LEVEL_NOTCONNECTED -> {
                        normalized = "disconnected";
                        connectedAt = 0;
                    }
                    case LEVEL_AUTH_FAILED -> normalized = "auth-failed";
                    case LEVEL_NONETWORK -> normalized = "offline";
                    case LEVEL_WAITING_FOR_USER_INPUT -> normalized = "auth";
                    case LEVEL_VPNPAUSED -> normalized = "paused";
                    default -> normalized = "connecting";
                }
                lastState = normalized;
                TunnelController.this.listener.onState(normalized, VpnStatus.getLastCleanLogMessage(TunnelController.this.context, true));
            }

            @Override public void setConnectedVPN(String uuid) {}
        };
        this.byteListener = (in, out, diffIn, diffOut) ->
                TunnelController.this.listener.onBytes(in, out, diffIn, diffOut);
        this.logListener = item -> {
            try {
                String message = item.getString(TunnelController.this.context);
                if (message == null || message.isEmpty()) return;
                // UDP 53 paths often duplicate packets; the engine logs these replay
                // warnings every second and they drown out useful status lines.
                if (message.contains("AEAD Decrypt error") || message.contains("PID_ERR replay")
                        || message.contains("bad packet ID") || message.contains("replay-window")) return;
                if (message.startsWith("MANAGEMENT:")) return;
                if (message.startsWith("Last exit reason reported")) return;
                if (message.startsWith("built by C=")) return;
                if (message.startsWith("P:WARNING: linker")) return;
                if (message.contains("libovpnexec.so")) return;
                if (message.contains("Reread (") && message.contains("log items")) return;
                if (message.trim().matches("^[a-z0-9_]+ = .*")) return; // engine option dump
                TunnelController.this.listener.onLog(message);
            } catch (Exception ignored) {}
        };
        VpnStatus.addStateListener(stateListener);
        VpnStatus.addByteCountListener(byteListener);
        VpnStatus.addLogListener(logListener);
        Intent intent = new Intent(this.context, OpenVPNService.class);
        intent.setAction(OpenVPNService.START_SERVICE);
        this.context.bindService(intent, connection, Context.BIND_AUTO_CREATE);
    }

    public void connect(VpnProfile profile, boolean forceUdp53, boolean splitTunnel) {
        if (profile == null) return;
        userDisconnect = false;
        connectedAt = 0;
        // Never rewrite the imported profile: the forced transport and route tweaks
        // are applied to a temporary copy that the service reads by UUID.
        VpnProfile runtime = profile.copy(profile.getName());
        if (runtime == null) return;
        applyOptions(runtime, forceUdp53, splitTunnel);
        ProfileManager.setTemporaryProfile(context, runtime);
        TransportPolicy.setLastProfile(context, profile.getUUIDString());
        PreferencesDefaults.prepare(context);
        VPNLaunchHelper.startOpenVpn(runtime, context, "Lumen connect button", true);
    }

    public static void applyOptions(VpnProfile profile, boolean forceUdp53, boolean splitTunnel) {
        profile.mRoutenopull = splitTunnel;
        profile.mUseDefaultRoutev6 = false;
        profile.mBlockUnusedAddressFamilies = true;
        profile.mPersistTun = false;
        profile.mAllowLocalLAN = true;
        profile.mPushPeerInfo = true;
        if (forceUdp53 && profile.mConnections != null) {
            for (de.blinkt.openvpn.core.Connection connection : profile.mConnections) {
                if (connection != null) {
                    connection.mUseUdp = true;
                    connection.mServerPort = "53";
                    connection.mUseCustomConfig = false;
                    connection.mProxyType = de.blinkt.openvpn.core.Connection.ProxyType.NONE;
                }
            }
        }
    }

    public void disconnect() {
        userDisconnect = true;
        ProfileManager.setConnectedVpnProfileDisconnected(context);
        if (service != null) {
            try { service.stopVPN(false); } catch (RemoteException e) { VpnStatus.logException(e); }
        } else {
            Intent intent = new Intent(context, OpenVPNService.class);
            intent.setAction(OpenVPNService.START_SERVICE);
            context.stopService(intent);
        }
        listener.onState("disconnected", "");
        connectedAt = 0;
    }

    public long connectedAt() { return connectedAt; }
    public boolean isBound() { return bound && service != null; }
    public boolean userDisconnected() { return userDisconnect; }

    /** True when Android is routing traffic through a VPN transport right now. */
    public boolean vpnTransportActive() {
        ConnectivityManager manager = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (manager == null) return false;
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities capabilities = manager.getNetworkCapabilities(network);
            if (capabilities != null && capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return true;
        }
        return false;
    }

    public void close() {
        VpnStatus.removeStateListener(stateListener);
        VpnStatus.removeByteCountListener(byteListener);
        VpnStatus.removeLogListener(logListener);
        if (bound) {
            try { context.unbindService(connection); } catch (IllegalArgumentException ignored) {}
            bound = false;
        }
        service = null;
    }
}
