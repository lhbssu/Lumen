package com.lumen.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.net.VpnService;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.Button;
import android.widget.CompoundButton;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import de.blinkt.openvpn.R;
import de.blinkt.openvpn.VpnProfile;
import de.blinkt.openvpn.core.ConfigParser;
import de.blinkt.openvpn.core.Connection;
import de.blinkt.openvpn.core.ProfileManager;
import de.blinkt.openvpn.core.VpnStatus;

/** The Lumen mobile UI; connection state is reported by the real OpenVPN service. */
public final class MainActivity extends Activity implements TunnelController.Listener {
    private static final int IMPORT_PROFILE = 10;
    private static final int VPN_PERMISSION = 30;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final List<String> logs = new ArrayList<>();
    private TunnelController tunnel;
    private LinearLayout content;
    private LinearLayout tabs;
    private Button connectButton;
    private TextView stateText;
    private TextView stateDetail;
    private TextView serverLine;
    private ImageView stateIcon;
    private TextView durationText;
    private TextView downloadText;
    private TextView uploadText;
    private TextView totalText;
    private TextView profileTitle;
    private ProgressBar progress;
    private String page = "connect";
    private String currentState = "disconnected";
    private String currentDetail = "";
    private long rx;
    private long tx;
    private long lastRx;
    private long lastTx;
    private double downSpeed;
    private double upSpeed;
    private long lastBytesAt;
    private VpnProfile pendingProfile;
    private String connectHint = "";
    private final Runnable hintSlow = () -> {
        if ("connecting".equals(currentState)) {
            connectHint = "仍在等待服务器响应…";
            updateStateUi();
        }
    };
    private final Runnable hintTimeout = () -> {
        if ("connecting".equals(currentState)) {
            connectHint = "连接超时：请断开后等待 10–20 秒再重试";
            updateStateUi();
        }
    };
    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            renderStats();
            handler.postDelayed(this, 1000);
        }
    };

    @Override protected void onCreate(Bundle savedInstanceState) {
        setTheme(TransportPolicy.isDark(this) ? R.style.Theme_Lumen_Dark : R.style.Theme_Lumen);
        super.onCreate(savedInstanceState);
        Ui.applyTheme(this);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        PreferencesDefaults.prepare(this);
        getWindow().setStatusBarColor(Ui.BG);
        getWindow().setNavigationBarColor(Ui.BG);
        tunnel = new TunnelController(this, this);
        setContentView(buildShell());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(Ui.dark ? 0 : mask, mask);
            }
        } else if (!Ui.dark) {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        handleIntent(getIntent());
        handler.post(ticker);
        requestNotificationPermission();
    }

    private View buildShell() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Ui.BG);

        LinearLayout header = Ui.row(this);
        header.setPadding(Ui.dp(this, 20), Ui.dp(this, 14), Ui.dp(this, 16), Ui.dp(this, 6));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.lumen_logo);
        header.addView(logo, new LinearLayout.LayoutParams(Ui.dp(this, 26), Ui.dp(this, 26)));
        LinearLayout names = Ui.column(this);
        names.setPadding(Ui.dp(this, 10), 0, Ui.dp(this, 8), 0);
        TextView appName = Ui.title(this, "Lumen", 22);
        profileTitle = Ui.text(this, "", 13, Ui.MUTED);
        profileTitle.setSingleLine(true);
        profileTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        names.addView(appName);
        names.addView(profileTitle);
        header.addView(names, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        TextView help = Ui.text(this, "?", 15, Ui.TEXT);
        help.setGravity(Gravity.CENTER);
        help.setBackground(Ui.buttonBackground(this, false));
        help.setOnClickListener(v -> showAbout());
        Ui.pressable(help);
        LinearLayout.LayoutParams helpParams = new LinearLayout.LayoutParams(Ui.dp(this, 36), Ui.dp(this, 36));
        helpParams.leftMargin = Ui.dp(this, 8);
        header.addView(help, helpParams);

        tabs = Ui.row(this);
        tabs.setBackground(Ui.segmentBackground(this, false));
        tabs.setPadding(Ui.dp(this, 3), Ui.dp(this, 3), Ui.dp(this, 3), Ui.dp(this, 3));
        LinearLayout.LayoutParams tabBarParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 44));
        tabBarParams.leftMargin = Ui.dp(this, 20);
        tabBarParams.rightMargin = Ui.dp(this, 20);
        tabBarParams.topMargin = Ui.dp(this, 6);

        content = Ui.column(this);
        content.setPadding(Ui.dp(this, 20), Ui.dp(this, 4), Ui.dp(this, 20), Ui.dp(this, 24));
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        scroll.addView(content);

        LinearLayout layout = Ui.column(this);
        layout.addView(header);
        layout.addView(tabs, tabBarParams);
        layout.addView(Ui.divider(this), new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 1)));
        layout.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        root.addView(layout);

        final int headerTop = header.getPaddingTop();
        final int contentBottom = content.getPaddingBottom();
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            int top;
            int bottom;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                top = bars.top;
                bottom = bars.bottom;
            } else {
                top = insets.getSystemWindowInsetTop();
                bottom = insets.getSystemWindowInsetBottom();
            }
            header.setPadding(header.getPaddingLeft(), headerTop + top, header.getPaddingRight(), header.getPaddingBottom());
            content.setPadding(content.getPaddingLeft(), content.getPaddingTop(), content.getPaddingRight(), contentBottom + bottom);
            return insets;
        });
        root.requestApplyInsets();

        rebuildTabs();
        setPage("connect");
        return root;
    }

    private void rebuildTabs() {
        if (tabs == null) return;
        tabs.removeAllViews();
        tabs.addView(tab("连接", "connect"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        tabs.addView(tab("服务器", "servers"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        tabs.addView(tab("日志", "logs"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        tabs.addView(tab("设置", "settings"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
    }

    private View tab(String text, String target) {
        LinearLayout item = Ui.column(this);
        item.setGravity(Gravity.CENTER);
        item.setTag(target);
        TextView label = Ui.text(this, text, 13, Ui.MUTED);
        label.setGravity(Gravity.CENTER);
        item.addView(label, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        item.setOnClickListener(v -> setPage(target));
        Ui.pressable(item);
        return item;
    }

    private void setPage(String next) {
        page = next;
        for (int i = 0; i < tabs.getChildCount(); i += 1) {
            LinearLayout item = (LinearLayout) tabs.getChildAt(i);
            boolean active = String.valueOf(item.getTag()).equals(page);
            TextView label = (TextView) item.getChildAt(0);
            label.setTextColor(active ? Ui.TEXT : Ui.MUTED);
            label.setTypeface(android.graphics.Typeface.create("sans-serif",
                    active ? android.graphics.Typeface.BOLD : android.graphics.Typeface.NORMAL));
            item.setBackground(active ? Ui.segmentBackground(this, true) : null);
            item.setElevation(active ? Ui.dp(this, 1) : 0);
        }
        content.removeAllViews();
        if ("connect".equals(page)) buildConnect();
        else if ("servers".equals(page)) buildServers();
        else if ("logs".equals(page)) buildLogs();
        else buildSettings();
    }

    private void buildConnect() {
        Ui.space(content, 20);
        FrameLayout ring = new FrameLayout(this);
        ring.setBackground(Ui.ringBackground(this));
        ring.setElevation(Ui.dp(this, 4));
        LinearLayout center = Ui.column(this);
        center.setGravity(Gravity.CENTER);
        stateIcon = new ImageView(this);
        stateIcon.setImageResource(R.drawable.ic_power);
        center.addView(stateIcon, new LinearLayout.LayoutParams(Ui.dp(this, 46), Ui.dp(this, 46)));
        progress = new ProgressBar(this);
        progress.setIndeterminate(true);
        progress.setVisibility("connecting".equals(currentState) ? View.VISIBLE : View.GONE);
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(Ui.dp(this, 22), Ui.dp(this, 22));
        progressParams.topMargin = Ui.dp(this, 8);
        center.addView(progress, progressParams);
        ring.addView(center, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        LinearLayout.LayoutParams ringParams = new LinearLayout.LayoutParams(Ui.dp(this, 176), Ui.dp(this, 176));
        ringParams.gravity = Gravity.CENTER_HORIZONTAL;
        content.addView(ring, ringParams);

        stateText = Ui.title(this, "未连接", 28);
        stateText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams stateParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        stateParams.topMargin = Ui.dp(this, 26);
        content.addView(stateText, stateParams);

        stateDetail = Ui.text(this, "", 14, Ui.MUTED);
        stateDetail.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams detailParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        detailParams.topMargin = Ui.dp(this, 10);
        content.addView(stateDetail, detailParams);

        serverLine = Ui.text(this, "", 12, Ui.MUTED);
        serverLine.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams serverParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        serverParams.topMargin = Ui.dp(this, 6);
        content.addView(serverLine, serverParams);

        connectButton = Ui.button(this, "连接", true);
        connectButton.setOnClickListener(v -> powerAction());
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 56));
        buttonParams.topMargin = Ui.dp(this, 30);
        content.addView(connectButton, buttonParams);

        LinearLayout statsCard = Ui.card(this);
        statsCard.setPadding(Ui.dp(this, 14), Ui.dp(this, 18), Ui.dp(this, 14), Ui.dp(this, 14));
        LinearLayout stats = Ui.row(this);
        stats.addView(metric("时长", "00:00:00", "duration"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        stats.addView(metric("下载", "0.0 Mbps", "down"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        stats.addView(metric("上传", "0.0 Mbps", "up"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        statsCard.addView(stats);
        statsCard.addView(Ui.divider(this), new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 1)));
        totalText = Ui.text(this, "本次 0 B ↓ · 0 B ↑", 12, Ui.MUTED);
        totalText.setGravity(Gravity.CENTER);
        totalText.setPadding(0, Ui.dp(this, 12), 0, Ui.dp(this, 2));
        statsCard.addView(totalText);
        LinearLayout.LayoutParams statsParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        statsParams.topMargin = Ui.dp(this, 34);
        content.addView(statsCard, statsParams);

        updateStateUi();
        updateProfileTitle();
        renderStats();
    }

    private View metric(String label, String value, String kind) {
        LinearLayout box = Ui.column(this);
        box.setGravity(Gravity.CENTER);
        TextView title = Ui.text(this, label, 12, Ui.MUTED);
        title.setGravity(Gravity.CENTER);
        TextView val = Ui.text(this, value, 18, Ui.TEXT);
        val.setGravity(Gravity.CENTER);
        val.setTypeface(android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.BOLD));
        box.addView(title);
        box.addView(val);
        if ("duration".equals(kind)) durationText = val;
        if ("down".equals(kind)) downloadText = val;
        if ("up".equals(kind)) uploadText = val;
        return box;
    }

    private void buildServers() {
        TextView title = Ui.title(this, "服务器", 28);
        content.addView(title);
        content.addView(Ui.text(this, "保存在本机 · 原配置不修改", 14, Ui.MUTED));
        Ui.space(content, 12);
        Button importButton = Ui.button(this, "+  导入 .ovpn 配置", true);
        importButton.setOnClickListener(v -> pickProfile());
        content.addView(importButton);
        Ui.space(content, 16);
        for (VpnProfile profile : sortedProfiles()) {
            LinearLayout card = Ui.card(this);
            TextView name = Ui.text(this, profile.getName(), 17, Ui.TEXT);
            card.addView(name);
            String transport = profile.mConnections.length > 0 ? (profile.mConnections[0].mUseUdp ? "UDP" : "TCP") : "UDP";
            String port = profile.mConnections.length > 0 ? profile.mConnections[0].mServerPort : "1194";
            boolean udp53 = "UDP".equals(transport) && "53".equals(port);
            card.addView(Ui.text(this, transport + " " + port + (udp53 || TransportPolicy.forceUdp53(this) ? " · 绕过模式" : ""), 14, udp53 ? Ui.ACCENT : Ui.MUTED));
            Ui.space(card, 10);
            Button choose = Ui.button(this, profile.getUUIDString().equals(TransportPolicy.lastProfile(this)) ? "当前节点" : "选择节点", false);
            choose.setOnClickListener(v -> {
                TransportPolicy.setLastProfile(this, profile.getUUIDString());
                updateProfileTitle();
                setPage("connect");
            });
            card.addView(choose);
            Button delete = Ui.button(this, "删除", false);
            delete.setOnClickListener(v -> confirmDelete(profile));
            card.addView(delete);
            content.addView(card);
            Ui.space(content, 10);
        }
        if (sortedProfiles().isEmpty()) content.addView(Ui.text(this, "还没有配置。导入与 Windows 相同的 .ovpn 文件即可使用。", 16, Ui.MUTED));
    }

    private void buildLogs() {
        TextView title = Ui.title(this, "日志", 28);
        content.addView(title);
        content.addView(Ui.text(this, "仅保存在本机；不含用户名、密码和私钥内容。", 14, Ui.MUTED));
        Ui.space(content, 12);
        LinearLayout actions = Ui.row(this);
        Button copy = Ui.button(this, "复制", false);
        copy.setOnClickListener(v -> copyLogs());
        actions.addView(copy, new LinearLayout.LayoutParams(0, Ui.dp(this, 46), 1));
        Button clear = Ui.button(this, "清空", false);
        clear.setOnClickListener(v -> { logs.clear(); setPage("logs"); });
        actions.addView(clear, new LinearLayout.LayoutParams(0, Ui.dp(this, 46), 1));
        content.addView(actions);
        Ui.space(content, 12);
        LinearLayout card = Ui.card(this);
        if (logs.isEmpty()) card.addView(Ui.text(this, "暂无日志", 15, Ui.MUTED));
        else {
            int start = Math.max(0, logs.size() - 160);
            for (String log : logs.subList(start, logs.size())) {
                TextView view = Ui.text(this, log, 11, Ui.MUTED);
                view.setTypeface(android.graphics.Typeface.MONOSPACE);
                card.addView(view);
            }
        }
        content.addView(card);
    }

    private View themeSegment() {
        LinearLayout segment = Ui.row(this);
        segment.setBackground(Ui.segmentBackground(this, false));
        segment.setPadding(Ui.dp(this, 3), Ui.dp(this, 3), Ui.dp(this, 3), Ui.dp(this, 3));
        String current = TransportPolicy.themeMode(this);
        String[][] options = {{"跟随系统", "system"}, {"浅色", "light"}, {"深色", "dark"}};
        for (String[] option : options) {
            boolean active = option[1].equals(current);
            LinearLayout item = Ui.column(this);
            item.setGravity(Gravity.CENTER);
            TextView label = Ui.text(this, option[0], 13, active ? Ui.TEXT : Ui.MUTED);
            label.setGravity(Gravity.CENTER);
            label.setTypeface(android.graphics.Typeface.create("sans-serif",
                    active ? android.graphics.Typeface.BOLD : android.graphics.Typeface.NORMAL));
            item.addView(label, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            item.setBackground(active ? Ui.segmentBackground(this, true) : null);
            item.setElevation(active ? Ui.dp(this, 1) : 0);
            item.setOnClickListener(v -> {
                TransportPolicy.setThemeMode(this, option[1]);
                recreate();
            });
            Ui.pressable(item);
            segment.addView(item, new LinearLayout.LayoutParams(0, Ui.dp(this, 34), 1));
        }
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 40));
        params.topMargin = Ui.dp(this, 10);
        segment.setLayoutParams(params);
        return segment;
    }

    private void buildSettings() {
        TextView title = Ui.title(this, "设置", 28);
        content.addView(title);
        content.addView(Ui.text(this, "默认即最优；需要更多控制时打开“高级模式”", 14, Ui.MUTED));

        content.addView(Ui.label(this, "外观"));
        LinearCard appearance = new LinearCard(this);
        appearance.addText("主题", "默认深色，可跟随系统或手动选择");
        appearance.addView(themeSegment());
        content.addView(appearance);

        content.addView(Ui.label(this, "安全"));
        LinearCard security = new LinearCard(this);
        security.addText("网络保护", "DNS 防泄漏、阻止 IPv6、断线自动重连默认开启。Android 的“始终开启 VPN / 屏蔽未使用 VPN 的连接”可在系统 VPN 设置中启用。");
        content.addView(security);

        content.addView(Ui.label(this, "凭据"));
        LinearCard account = new LinearCard(this);
        account.addButton("管理本机凭据", v -> manageCredentials());
        account.addText("二次验证（自动）", "服务器发起 CRV1 动态挑战时，系统会弹出输入提示。");
        content.addView(account);

        content.addView(Ui.label(this, "高级"));
        LinearCard advanced = new LinearCard(this);
        advanced.addSwitch("高级模式", "显示强制 UDP 53、分流隧道与协议编辑；关闭后只保留基础设置。",
                TransportPolicy.advanced(this), (view, checked) -> {
                    TransportPolicy.preferences(this).edit().putBoolean("advanced", checked).apply();
                    Toast.makeText(this, checked ? "已显示高级选项" : "已隐藏高级选项", Toast.LENGTH_SHORT).show();
                    setPage("settings");
                });
        if (TransportPolicy.advanced(this)) {
            advanced.addDivider();
            advanced.addSwitch("强制 UDP 53", "忽略配置里的传输和端口；服务器必须监听 UDP 53",
                    TransportPolicy.forceUdp53(this), (view, checked) -> {
                        TransportPolicy.preferences(this).edit().putBoolean("force_udp53", checked).apply();
                        if ("connected".equals(currentState)) Toast.makeText(this, "将在下次连接生效", Toast.LENGTH_SHORT).show();
                    });
            advanced.addDivider();
            advanced.addSwitch("分流隧道", "忽略服务器推送的路由与 DNS；只保留 VPN 内部地址",
                    TransportPolicy.splitTunnel(this), (view, checked) -> {
                        TransportPolicy.preferences(this).edit().putBoolean("split_tunnel", checked).apply();
                        if ("connected".equals(currentState)) Toast.makeText(this, "将在下次连接生效", Toast.LENGTH_SHORT).show();
                    });
            advanced.addDivider();
            VpnProfile profile = selectedProfile();
            String port = profile != null && profile.mConnections.length > 0 ? profile.mConnections[0].mServerPort : "1194";
            advanced.addText("传输与端口", "UDP / " + port + " · " + (TransportPolicy.forceUdp53(this) ? "已强制 UDP 53" : "使用配置文件"));
            advanced.addButton("编辑节点地址、协议与端口", v -> editProtocol());
        }
        content.addView(advanced);

        content.addView(Ui.label(this, "关于"));
        LinearCard about = new LinearCard(this);
        about.addText("Lumen Android 1.2.0", "OpenVPN 2.x · VpnService · 无需 Root\n基于 ics-openvpn 0.7.69（GPLv2）。");
        about.addButton("系统 VPN 设置", v -> {
            try { startActivity(new Intent("android.net.vpn.SETTINGS")); } catch (Exception e) { Toast.makeText(this, e.getMessage(), Toast.LENGTH_SHORT).show(); }
        });
        content.addView(about);
        Ui.space(content, 18);
    }

    private void powerAction() {
        if (Arrays.asList("connected", "connecting", "auth", "paused").contains(currentState)) {
            tunnel.disconnect();
            return;
        }
        VpnProfile profile = selectedProfile();
        if (profile == null) {
            Toast.makeText(this, "请先导入 .ovpn 配置", Toast.LENGTH_LONG).show();
            pickProfile();
            return;
        }
        if (profile.mAuthenticationType == VpnProfile.TYPE_KEYSTORE || profile.mAuthenticationType == VpnProfile.TYPE_USERPASS_KEYSTORE
                || profile.mAuthenticationType == VpnProfile.TYPE_PKCS12 || profile.mAuthenticationType == VpnProfile.TYPE_USERPASS_PKCS12) {
            Toast.makeText(this, "请导入内嵌证书与私钥的 .ovpn；当前版本不支持 Android 系统证书库或外部 PKCS#12。", Toast.LENGTH_LONG).show();
            return;
        }
        pendingProfile = profile;
        Intent permission = VpnService.prepare(this);
        if (permission != null) startActivityForResult(permission, VPN_PERMISSION);
        else startTunnel(profile);
    }

    private void startTunnel(VpnProfile profile) {
        addLog("INFO · 正在启动 UDP/TCP 隧道");
        connectHint = "";
        handler.removeCallbacks(hintSlow);
        handler.removeCallbacks(hintTimeout);
        handler.postDelayed(hintSlow, 12000);
        handler.postDelayed(hintTimeout, 30000);
        try {
            tunnel.connect(profile, TransportPolicy.forceUdp53(this), TransportPolicy.splitTunnel(this));
        } catch (Exception e) {
            VpnStatus.logException(e);
            Toast.makeText(this, "无法启动隧道：" + e.getLocalizedMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void pickProfile() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/x-openvpn-profile", "application/ovpn", "application/octet-stream", "text/plain"});
        startActivityForResult(intent, IMPORT_PROFILE);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == VPN_PERMISSION) {
            if (resultCode == RESULT_OK && pendingProfile != null) startTunnel(pendingProfile);
            else Toast.makeText(this, "需要允许 Android 的 VPN 连接请求", Toast.LENGTH_LONG).show();
            pendingProfile = null;
            return;
        }
        if (requestCode != IMPORT_PROFILE || resultCode != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        try { getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) {}
        Toast.makeText(this, "正在读取配置…", Toast.LENGTH_SHORT).show();
        worker.execute(() -> importProfile(uri));
    }

    private void importProfile(Uri uri) {
        File temp = null;
        try {
            byte[] bytes = readAll(uri, 2 * 1024 * 1024);
            String source = new String(bytes, StandardCharsets.UTF_8);
            List<String> dangerous = TransportPolicy.findDangerousDirectives(source);
            if (!dangerous.isEmpty()) throw new SecurityException("配置包含需要本机脚本、外部组件或管理通道的指令：" + TextUtils.join(", ", dangerous));
            temp = new File(getCacheDir(), "lumen-import.ovpn");
            try (FileOutputStream output = new FileOutputStream(temp)) { output.write(bytes); }
            ConfigParser parser = new ConfigParser();
            parser.parseConfig(new InputStreamReader(new FileInputStream(temp), StandardCharsets.UTF_8));
            VpnProfile profile = parser.convertProfile();
            profile.mName = displayName(uri);
            embedFile(profile, "ca", VpnProfile.DISPLAYNAME_TAG + "ca" + VpnProfile.INLINE_TAG);
            embedFile(profile, "cert", VpnProfile.DISPLAYNAME_TAG + "cert" + VpnProfile.INLINE_TAG);
            embedFile(profile, "key", VpnProfile.DISPLAYNAME_TAG + "key" + VpnProfile.INLINE_TAG);
            embedFile(profile, "ta", VpnProfile.DISPLAYNAME_TAG + "tls-auth" + VpnProfile.INLINE_TAG);
            ProfileManager manager = ProfileManager.getInstance(this);
            for (VpnProfile existing : new ArrayList<>(manager.getProfiles())) {
                if (existing.importedProfileHash != null && existing.importedProfileHash.equals(profile.importedProfileHash)) {
                    runOnUiThread(() -> Toast.makeText(this, "此配置已经导入：" + existing.getName(), Toast.LENGTH_LONG).show());
                    TransportPolicy.setLastProfile(this, existing.getUUIDString());
                    return;
                }
            }
            ProfileManager.saveProfile(this, profile);
            manager.addProfile(profile);
            manager.saveProfileList(this);
            TransportPolicy.setLastProfile(this, profile.getUUIDString());
            runOnUiThread(() -> {
                Toast.makeText(this, "已导入 " + profile.getName(), Toast.LENGTH_SHORT).show();
                updateProfileTitle();
                setPage("connect");
            });
        } catch (SecurityException e) {
            runOnUiThread(() -> Toast.makeText(this, e.getMessage(), Toast.LENGTH_LONG).show());
        } catch (Exception e) {
            VpnStatus.logException(e);
            runOnUiThread(() -> Toast.makeText(this, "导入失败：" + e.getLocalizedMessage(), Toast.LENGTH_LONG).show());
        } finally {
            if (temp != null) temp.delete();
        }
    }

    private void embedFile(VpnProfile profile, String type, String marker) throws IOException {
        String filename;
        if ("ca".equals(type)) filename = profile.mCaFilename;
        else if ("cert".equals(type)) filename = profile.mClientCertFilename;
        else if ("key".equals(type)) filename = profile.mClientKeyFilename;
        else filename = profile.mTLSAuthFilename;
        if (TextUtils.isEmpty(filename) || VpnProfile.isEmbedded(filename)) return;
        File file = new File(getCacheDir(), filename);
        if (!file.isFile()) throw new IOException("缺少引用的文件：" + filename + "。请使用包含 <ca>/<cert>/<key>/<tls-crypt> 的单文件 .ovpn。");
        byte[] data = readAll(new FileInputStream(file), (int) VpnProfile.MAX_EMBED_FILE_SIZE);
        String embedded = marker + new String(data, StandardCharsets.UTF_8);
        if ("ca".equals(type)) profile.mCaFilename = embedded;
        else if ("cert".equals(type)) profile.mClientCertFilename = embedded;
        else if ("key".equals(type)) profile.mClientKeyFilename = embedded;
        else profile.mTLSAuthFilename = embedded;
    }

    private String displayName(Uri uri) {
        try (android.database.Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (!TextUtils.isEmpty(name)) return name.replaceFirst("\\.(ovpn|conf)$", "");
            }
        } catch (Exception ignored) {}
        return "OpenVPN 节点";
    }

    private byte[] readAll(Uri uri, int limit) throws IOException {
        try (InputStream input = getContentResolver().openInputStream(uri)) {
            if (input == null) throw new IOException("无法打开配置");
            return readAll(input, limit);
        }
    }

    private byte[] readAll(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) != -1) {
            output.write(buffer, 0, count);
            if (output.size() > limit) throw new IOException("文件超过大小限制");
        }
        return output.toByteArray();
    }

    private List<VpnProfile> sortedProfiles() {
        List<VpnProfile> profiles = new ArrayList<>(ProfileManager.getInstance(this).getProfiles());
        profiles.sort((a, b) -> a.getName().compareToIgnoreCase(b.getName()));
        return profiles;
    }

    private VpnProfile selectedProfile() {
        String uuid = TransportPolicy.lastProfile(this);
        VpnProfile profile = uuid.isEmpty() ? null : ProfileManager.get(this, uuid);
        if (profile == null && !sortedProfiles().isEmpty()) {
            profile = sortedProfiles().get(0);
            TransportPolicy.setLastProfile(this, profile.getUUIDString());
        }
        return profile;
    }

    private void updateProfileTitle() {
        VpnProfile profile = selectedProfile();
        if (profileTitle != null) profileTitle.setText(profile == null ? "未选择节点" : profile.getName());
    }

    private void editProtocol() {
        VpnProfile profile = selectedProfile();
        if (profile == null) { Toast.makeText(this, "请先导入配置", Toast.LENGTH_SHORT).show(); return; }
        if (TransportPolicy.forceUdp53(this)) { Toast.makeText(this, "已强制 UDP 53，关闭此选项后才能编辑传输参数", Toast.LENGTH_LONG).show(); return; }
        LinearLayout form = Ui.column(this);
        EditText host = new EditText(this);
        host.setHint("服务器地址");
        host.setSingleLine(true);
        host.setText(profile.mConnections.length > 0 ? profile.mConnections[0].mServerName : "");
        EditText port = new EditText(this);
        port.setHint("端口");
        port.setInputType(InputType.TYPE_CLASS_NUMBER);
        port.setText(profile.mConnections.length > 0 ? profile.mConnections[0].mServerPort : "1194");
        String[] protocols = {"UDP", "TCP"};
        android.widget.Spinner spinner = new android.widget.Spinner(this);
        spinner.setAdapter(new android.widget.ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, protocols));
        spinner.setSelection(profile.mConnections.length > 0 && profile.mConnections[0].mUseUdp ? 0 : 1);
        form.addView(host); form.addView(port); form.addView(spinner);
        new AlertDialog.Builder(this).setTitle("协议参数（下次连接生效）").setView(form)
                .setNegativeButton("取消", null).setPositiveButton("保存", (dialog, which) -> {
                    try {
                        if (profile.mConnections.length == 0) profile.mConnections = new Connection[]{new Connection()};
                        profile.mConnections[0].mServerName = host.getText().toString().trim();
                        profile.mConnections[0].mServerPort = String.valueOf(TransportPolicy.port(Integer.parseInt(port.getText().toString())));
                        profile.mConnections[0].mUseUdp = spinner.getSelectedItemPosition() == 0;
                        ProfileManager.saveProfile(this, profile);
                        Toast.makeText(this, "已保存", Toast.LENGTH_SHORT).show();
                    } catch (Exception e) { Toast.makeText(this, "地址或端口无效", Toast.LENGTH_LONG).show(); }
                }).show();
    }

    private void manageCredentials() {
        VpnProfile profile = selectedProfile();
        if (profile == null) { Toast.makeText(this, "请先导入配置", Toast.LENGTH_SHORT).show(); return; }
        if (profile.mAuthenticationType != VpnProfile.TYPE_USERPASS && profile.mAuthenticationType != VpnProfile.TYPE_USERPASS_CERTIFICATES) {
            Toast.makeText(this, "当前配置使用证书认证，不需要用户名密码。", Toast.LENGTH_SHORT).show();
            return;
        }
        LinearLayout form = Ui.column(this);
        EditText username = new EditText(this);
        username.setHint("用户名"); username.setSingleLine(true); username.setText(profile.mUsername);
        EditText password = new EditText(this);
        password.setHint("密码（仅保存在本机）"); password.setSingleLine(true);
        password.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        password.setText(profile.mPassword);
        form.addView(username); form.addView(password);
        new AlertDialog.Builder(this).setTitle("本机凭据").setView(form).setNegativeButton("取消", null)
                .setPositiveButton("保存", (dialog, which) -> {
                    profile.mUsername = username.getText().toString();
                    profile.mPassword = password.getText().toString();
                    ProfileManager.saveProfile(this, profile);
                    Toast.makeText(this, "已保存；不会写入日志", Toast.LENGTH_SHORT).show();
                }).show();
    }

    private void confirmDelete(VpnProfile profile) {
        new AlertDialog.Builder(this).setTitle("删除配置").setMessage(profile.getName())
                .setNegativeButton("取消", null).setPositiveButton("删除", (dialog, which) -> {
                    if (profile.getUUIDString().equals(VpnStatus.getLastConnectedVPNProfile())) tunnel.disconnect();
                    ProfileManager.getInstance(this).removeProfile(this, profile);
                    updateProfileTitle();
                    setPage("servers");
                }).show();
    }

    private void showAbout() {
        new AlertDialog.Builder(this).setTitle("Lumen Android 1.0.0")
                .setMessage("基于 ics-openvpn 0.7.69 / OpenVPN 2.x。\n\n使用 Android 官方 VpnService，无需 Root。\nDNS 防泄漏、IPv6 阻断与自动重连默认开启。\n\n“强制 UDP 53”只改变运行参数，不修改原配置；服务器必须监听 UDP 53。\n\n本项目与上游均使用 GPLv2 许可，无“零日志”或无条件解锁保证。")
                .setPositiveButton("知道了", null).show();
    }

    private void copyLogs() {
        ClipboardManager manager = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        manager.setPrimaryClip(ClipData.newPlainText("Lumen logs", TextUtils.join("\n", logs)));
        Toast.makeText(this, "已复制；分享前请检查日志中的地址", Toast.LENGTH_LONG).show();
    }

    private void addLog(String message) {
        String time = new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date());
        String redacted = message.replaceAll("(?i)(password|passwd|private key)[^\\n]*", "$1 [redacted]");
        handler.post(() -> {
            logs.add(time + "  " + redacted);
            if (logs.size() > 500) logs.remove(0);
            if ("logs".equals(page)) setPage("logs");
        });
    }

    private void updateStateUi() {
        if (stateText == null) return;
        String title;
        int color = Ui.TEXT;
        switch (currentState) {
            case "connected" -> { title = "已连接"; color = Ui.GREEN; }
            case "connecting" -> { title = "正在连接"; color = Ui.ACCENT; }
            case "auth" -> { title = "需要验证"; color = Ui.AMBER; }
            case "auth-failed" -> { title = "验证失败"; color = Ui.RED; }
            case "offline" -> { title = "网络不可用"; color = Ui.RED; }
            case "paused" -> { title = "已暂停"; color = Ui.AMBER; }
            default -> title = "未连接";
        }
        stateText.setText(title);
        stateText.setTextColor(color);
        if (stateIcon != null) {
            stateIcon.setColorFilter(color);
            stateIcon.setAlpha("connected".equals(currentState) || "connecting".equals(currentState) ? 1f : 0.75f);
        }
        if (progress != null) progress.setVisibility("connecting".equals(currentState) ? View.VISIBLE : View.GONE);
        if (connectButton != null) connectButton.setText(Arrays.asList("connected", "connecting", "auth", "paused").contains(currentState) ? "断开连接" : "连接");
        VpnProfile profile = selectedProfile();
        boolean udp53 = profile != null && ((profile.mConnections.length > 0 && profile.mConnections[0].mUseUdp && "53".equals(profile.mConnections[0].mServerPort)) || TransportPolicy.forceUdp53(this));
        if (serverLine != null) {
            if (profile != null && profile.mConnections.length > 0) {
                de.blinkt.openvpn.core.Connection conn = profile.mConnections[0];
                serverLine.setText(conn.mServerName + ":" + conn.mServerPort + " · " + (conn.mUseUdp ? "UDP" : "TCP"));
            } else {
                serverLine.setText("");
            }
        }
        if (stateDetail != null) {
            String mode = udp53 ? "UDP 53 · 绕过模式" : "OpenVPN";
            String detail;
            switch (currentState) {
                case "connected" -> detail = mode;
                case "connecting" -> detail = (udp53 ? "正在协商 TLS · UDP 53" : "正在协商 TLS · OpenVPN")
                        + (connectHint.isEmpty() ? "" : "\n" + connectHint);
                case "auth" -> detail = "等待服务器验证";
                case "auth-failed" -> detail = TextUtils.isEmpty(currentDetail) ? "验证失败，请检查凭据" : currentDetail;
                case "offline" -> detail = "网络不可用";
                case "paused" -> detail = "连接已暂停";
                default -> detail = profile == null ? "请先导入 .ovpn 配置" : mode;
            }
            stateDetail.setText(detail);
        }
    }

    private void renderStats() {
        long seconds = tunnel == null || tunnel.connectedAt() == 0 ? 0 : Math.max(0, (System.currentTimeMillis() - tunnel.connectedAt()) / 1000);
        if (durationText != null) durationText.setText(String.format(Locale.US, "%02d:%02d:%02d", seconds / 3600, (seconds / 60) % 60, seconds % 60));
        if (downloadText != null) downloadText.setText(String.format(Locale.US, "%.1f Mbps", downSpeed));
        if (uploadText != null) uploadText.setText(String.format(Locale.US, "%.1f Mbps", upSpeed));
        if (totalText != null) totalText.setText("本次 " + bytes(rx) + " ↓ · " + bytes(tx) + " ↑");
    }

    private static String bytes(long value) {
        if (value < 1024) return value + " B";
        if (value < 1024 * 1024) return String.format(Locale.US, "%.1f KB", value / 1024d);
        return String.format(Locale.US, "%.1f MB", value / 1024d / 1024d);
    }

    private void requestNotificationPermission() {
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 40);
        }
    }

    private void handleIntent(Intent intent) {
        if (intent != null && intent.getStringExtra("page") != null) {
            String target = intent.getStringExtra("page");
            if ("logs".equals(target)) setPage("logs");
        }
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) worker.execute(() -> importProfile(intent.getData()));
    }

    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); handleIntent(intent); }

    @Override public void onState(String state, String detail) {
        handler.post(() -> {
            if (!"connecting".equals(state)) {
                handler.removeCallbacks(hintSlow);
                handler.removeCallbacks(hintTimeout);
                connectHint = "";
            }
            if ("connected".equals(state) && !"connected".equals(currentState)) {
                rx = 0; tx = 0; lastRx = 0; lastTx = 0; lastBytesAt = 0;
                downSpeed = 0; upSpeed = 0;
                addLog("INFO · 隧道已建立");
            }
            if ("disconnected".equals(state) && !"disconnected".equals(currentState)) addLog("INFO · 隧道已关闭");
            currentState = state;
            currentDetail = detail;
            if ("disconnected".equals(state)) { rx = 0; tx = 0; lastRx = 0; lastTx = 0; lastBytesAt = 0; downSpeed = 0; upSpeed = 0; }
            updateStateUi();
            renderStats();
        });
    }

    @Override public void onBytes(long in, long out, long diffIn, long diffOut) {
        handler.post(() -> {
            long now = System.currentTimeMillis();
            if (lastBytesAt == 0 || in < lastRx || out < lastTx) {
                lastRx = Math.max(0, in);
                lastTx = Math.max(0, out);
                lastBytesAt = now;
                rx = lastRx;
                tx = lastTx;
                renderStats();
                return;
            }
            double seconds = (now - lastBytesAt) / 1000d;
            if (seconds >= 0.5) {
                downSpeed = Math.max(0, (in - lastRx) * 8d / seconds / 1000000d);
                upSpeed = Math.max(0, (out - lastTx) * 8d / seconds / 1000000d);
                lastRx = in;
                lastTx = out;
                lastBytesAt = now;
            }
            rx = Math.max(0, in);
            tx = Math.max(0, out);
            renderStats();
        });
    }

    @Override public void onLog(String message) { addLog(message); }

    @Override protected void onResume() {
        super.onResume();
        // Cold start while the VPN service is still connected: show reality instead
        // of waiting for the next state callback.
        if ("disconnected".equals(currentState) && tunnel != null && tunnel.vpnTransportActive()
                && VpnStatus.getLastConnectedVPNProfile() != null) {
            currentState = "connected";
            currentDetail = "";
            updateStateUi();
        }
    }

    @Override protected void onDestroy() {
        handler.removeCallbacks(ticker);
        handler.removeCallbacks(hintSlow);
        handler.removeCallbacks(hintTimeout);
        if (tunnel != null) tunnel.close();
        super.onDestroy();
    }
}

/** Small card builder avoids adding a material/Compose runtime to the VPN app. */
final class LinearCard extends LinearLayout {
    LinearCard(Context context) {
        super(context);
        setOrientation(VERTICAL);
        setBackground(Ui.cardBackground(context));
        setElevation(Ui.dp(context, 2));
        setPadding(Ui.dp(context, 20), Ui.dp(context, 14), Ui.dp(context, 20), Ui.dp(context, 14));
    }
    void addText(String title, String description) {
        addView(Ui.text(getContext(), title, 16, Ui.TEXT));
        addView(Ui.text(getContext(), description, 13, Ui.MUTED));
    }
    void addDivider() { addView(Ui.divider(getContext()), new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(getContext(), 1))); }
    void addSwitch(String title, String description, boolean checked, CompoundButton.OnCheckedChangeListener listener) {
        LinearLayout row = Ui.row(getContext());
        LinearLayout text = Ui.column(getContext());
        text.addView(Ui.text(getContext(), title, 16, Ui.TEXT));
        text.addView(Ui.text(getContext(), description, 13, Ui.MUTED));
        row.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Switch toggle = new Switch(getContext());
        toggle.setChecked(checked);
        toggle.setOnCheckedChangeListener(listener);
        row.addView(toggle);
        addView(row);
    }
    void addButton(String title, View.OnClickListener listener) {
        Button button = Ui.button(getContext(), title, false);
        button.setOnClickListener(listener);
        addView(button);
    }
}

