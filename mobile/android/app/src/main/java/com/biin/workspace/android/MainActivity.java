package com.biin.workspace.android;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.AnimatedVectorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Message;
import android.print.PrintManager;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;

public final class MainActivity extends Activity {
    private static final int PICK_FILE = 26;
    private static final int PICK_CONTRACT = 75;
    private NativeReview contractPicker;
    private static final int PICK_LEAD = 86;
    private NativeLeadIntake leadPicker;
    private long contractDocument;
    private static final String[] TAB_IDS = {"overview", "projects", "calendar", "entries", "more"};
    private static final String[] TAB_TITLES = {"总览", "项目", "日历", "流水", "我的"};
    private static final int[] TAB_ICONS = {R.drawable.ic_overview, R.drawable.ic_projects,
            R.drawable.ic_calendar, R.drawable.ic_entries, R.drawable.ic_more};

    private final ExecutorService background = Executors.newCachedThreadPool();
    private final LinearLayout[] tabs = new LinearLayout[TAB_IDS.length];
    private final ImageView[] tabIcons = new ImageView[TAB_IDS.length];
    private final TextView[] tabLabels = new TextView[TAB_IDS.length];
    private SharedPreferences preferences;
    private LinearLayout root;
    private LinearLayout header;
    private int floatingSpace;
    private LinearLayout stage;
    private LinearLayout navigation;
    private FrameLayout body;
    private TextView title;
    private ImageButton workspaceButton;
    private ImageButton helpButton;
    private ImageButton refreshButton;
    private ImageButton backButton;
    private ImageView brand;
    private NativeWorkspace screens;
    PreviousPages previousPages;
    private NativeGuide connectGuide;
    private ProgressBar progress;
    private WebView web;
    private WorkspaceOrigin origin;
    private WorkspaceExports exports;
    private ValueCallback<Uri[]> fileCallback;
    private WebView pickerWeb;
    private String pickerUrl;
    private long pickerDocument;
    private View sheet, floating;
    private String remembered = "";
    private String bridgeSource = "";
    private String currentTab = "";
    private String failedUrl = "";
    private boolean documentFailed;
    private boolean bridgeReady;
    private boolean busy;
    int canvas, surface, text, muted, accent, accentContainer, onAction, errorTone;
    private long session;
    private long document;
    private long navigationRequest;

    @Override public void onCreate(Bundle state) {
        // The system owns the starting window. Keep its artwork out of the live window.
        setTheme(R.style.AppTheme);
        super.onCreate(state);
        canvas = getColor(R.color.canvas);
        surface = getColor(R.color.surface);
        text = getColor(R.color.text_primary);
        muted = getColor(R.color.text_secondary);
        accent = getColor(R.color.accent);
        accentContainer = getColor(R.color.accent_container);
        onAction = getColor(R.color.on_action);
        errorTone = getColor(R.color.error_text);
        previousPages = new PreviousPages(this);
        preferences = getSharedPreferences("workspace", MODE_PRIVATE);
        remembered = preferences.getString("address", "");
        try (InputStream script = getAssets().open("workspace.js")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            while ((read = script.read(chunk)) != -1) bytes.write(chunk, 0, read);
            bridgeSource = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception unavailable) {
            bridgeSource = "";
        }

        root = column();
        root.setBackground(new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{
                new android.graphics.drawable.ColorDrawable(canvas), TodayHeader.dawn(this)
        }));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                safeEdges(safe.left, safe.top, safe.right, safe.bottom);
            } else {
                safeEdges(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return android.os.Build.VERSION.SDK_INT >= 30
                    ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        if (android.os.Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        if (android.os.Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
        if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        getWindow().setStatusBarColor(android.graphics.Color.TRANSPARENT);
        getWindow().setNavigationBarColor(android.graphics.Color.TRANSPARENT);
        int lightBars = getResources().getBoolean(R.bool.light_bars)
                ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0;
        getWindow().getDecorView().setSystemUiVisibility(lightBars | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);

        header = new LinearLayout(this);
        header.setZ(dp(10));
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(16), 0, dp(12), 0);
        backButton = iconButton(R.drawable.ic_back, "返回", this::back);
        backButton.setVisibility(View.GONE);
        header.addView(backButton);
        brand = new ImageView(this);
        brand.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        if (state == null && ValueAnimator.areAnimatorsEnabled()) {
            brand.setImageResource(R.drawable.biin_launch_sweep);
            brand.postOnAnimation(() -> {
                if (brand.isShown() && ValueAnimator.areAnimatorsEnabled()) {
                    ((AnimatedVectorDrawable) brand.getDrawable()).start();
                }
            });
        } else {
            brand.setImageResource(R.drawable.biin_launch_mark);
        }
        header.addView(brand, new LinearLayout.LayoutParams(dp(32), dp(32)));
        title = text(getString(R.string.app_name), 17, text, true);
        title.setMinHeight(dp(56));
        LinearLayout.LayoutParams titleLayout = new LinearLayout.LayoutParams(0, -2, 1);
        titleLayout.setMarginStart(dp(9));
        header.addView(title, titleLayout);
        title.setGravity(Gravity.CENTER_VERTICAL);
        helpButton = helpIcon(() -> {
            if (screens != null) screens.help();
            else if (connectGuide != null) connectGuide.open("connect");
        });
        helpButton.setVisibility(View.GONE);
        header.addView(helpButton);
        refreshButton = iconButton(R.drawable.ic_refresh, "刷新", () -> {
            if (screens != null) screens.reload();
        });
        refreshButton.setVisibility(View.GONE);
        header.addView(refreshButton);
        workspaceButton = iconButton(R.drawable.ic_workspace, "工作空间与退出", this::manageWorkspace);
        header.addView(workspaceButton);
        for (ImageButton control : new ImageButton[]{backButton, refreshButton, workspaceButton, helpButton}) {
            GradientDrawable circle = floatingGlass();
            circle.setCornerRadius(dp(24));
            circle.setAlpha(160);
            control.setBackground(new RippleDrawable(ColorStateList.valueOf((accent & 0x00ffffff) | 0x22000000),
                    new android.graphics.drawable.InsetDrawable(circle, dp(4)), null));
            control.setLayoutParams(new LinearLayout.LayoutParams(dp(48), dp(48)));
            control.setPadding(dp(12), dp(12), dp(12), dp(12));
        }
        root.addView(header);

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        progress.setIndeterminateTintList(ColorStateList.valueOf(accent));
        progress.setVisibility(View.INVISIBLE);
        root.addView(progress, new LinearLayout.LayoutParams(-1, dp(2)));

        stage = new LinearLayout(this);
        stage.setClipChildren(false);
        stage.setClipToPadding(false);
        root.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1));
        body = new FrameLayout(this);
        body.setClipChildren(false);
        body.addOnLayoutChangeListener((v, l, t, r, b, oldL, oldT, oldR, oldB) -> framePanel());
        stage.addOnLayoutChangeListener((v, l, t, r, b, oldL, oldT, oldR, oldB) -> framePanel());
        navigation = new LinearLayout(this);
        navigation.setGravity(Gravity.CENTER);
        navigation.setPadding(dp(4), dp(4), dp(4), dp(4));
        navigation.setBackground(floatingGlass());
        for (int i = 0; i < tabs.length; i++) {
            final String id = TAB_IDS[i];
            LinearLayout tab = tabs[i] = column();
            tab.setGravity(Gravity.CENTER);
            tab.setContentDescription(TAB_TITLES[i]);
            tab.setFocusable(true);
            tab.setMinimumHeight(dp(56));
            tab.setOnClickListener(view -> protectDraft(() -> {
                if (screens != null) screens.tab(id);
            }));
            ImageView icon = tabIcons[i] = new ImageView(this);
            icon.setImageResource(TAB_ICONS[i]);
            icon.setPadding(0, dp(4), 0, dp(4));
            tab.addView(icon, new LinearLayout.LayoutParams(dp(56), dp(32)));
            TextView label = tabLabels[i] = text(TAB_TITLES[i], 12, muted, true);
            label.setGravity(Gravity.CENTER);
            label.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            label.setPadding(0, dp(2), 0, 0);
            tab.addView(label);
        }
        arrangeNavigation(getResources().getConfiguration());
        setContentView(root);
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }

        exports = new WorkspaceExports(this, background);
        WorkspaceOrigin previous = WorkspaceOrigin.parse(remembered);
        if (previous == null) showConnect("");
        else connect(previous);
    }

    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        arrangeNavigation(configuration);
        if (screens != null) screens.resize();
    }

    private void arrangeNavigation(Configuration configuration) {
        boolean rail = configuration.screenWidthDp >= 600 && configuration.screenHeightDp >= 500
                && configuration.fontScale <= 1.5f;
        stage.removeAllViews();
        navigation.removeAllViews();
        stage.setOrientation(rail ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        navigation.setOrientation(rail ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        for (LinearLayout tab : tabs) {
            navigation.addView(tab, rail ? new LinearLayout.LayoutParams(-1, -2)
                    : new LinearLayout.LayoutParams(0, -2, 1));
        }
        navigation.setElevation(dp(5));
        stage.addView(body, rail ? new LinearLayout.LayoutParams(0, -1, 1)
                : new LinearLayout.LayoutParams(-1, 0, 1));
        LinearLayout.LayoutParams dock = new LinearLayout.LayoutParams(rail ? dp(88) : -1, rail ? -1 : -2);
        dock.setMargins(dp(12), dp(8), dp(12), dp(10));
        stage.addView(navigation, rail ? 0 : 1, dock);
    }

    // Web editors retain their safe viewport. Extend native lists behind the fixed controls
    // and pad the scroll range so both the first and last rows can be read in full.
    private void safeEdges(int left, int top, int right, int bottom) {
        root.setPadding(left, 0, right, 0);
        header.setPadding(dp(16), top, dp(12), 0);
        stage.setPadding(0, 0, 0, bottom);
    }

    private void framePanel() {
        if (sheet == null || sheet.getParent() != body) return;
        int top = Math.max(0, stage.getTop());
        int bottom = Math.max(0, stage.getHeight() - body.getBottom());
        FrameLayout.LayoutParams frame = (FrameLayout.LayoutParams) sheet.getLayoutParams();
        if (frame.topMargin != -top || frame.bottomMargin != -bottom) {
            frame.setMargins(0, -top, 0, -bottom);
            sheet.setLayoutParams(frame);
        }
        sheet.setPadding(0, top, 0, bottom + floatingSpace);
    }

    private void showConnect(String message) {
        navigation.setVisibility(View.GONE);
        workspaceButton.setVisibility(View.GONE);
        title.setText(R.string.app_name);
        LinearLayout panel = panel();
        panel.addView(text("连接工作空间", 28, text, true));
        panel.addView(text("使用工作室的 HTTPS 域名和已有账号登录。", 16, muted, false));
        EditText input = new EditText(this);
        input.setSingleLine();
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("workspace.example.com");
        input.setText(remembered);
        input.setTextSize(16);
        input.setTextColor(text);
        input.setHintTextColor(muted);
        input.setPadding(dp(12), dp(10), dp(12), dp(10));
        input.setBackground(background(surface, dp(12)));
        input.setMinHeight(dp(52));
        addBlock(panel, input, 20, -2);

        TextView status = text(message, 14, errorTone, false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        addBlock(panel, status, 10, -2);

        Button connect = button("连接工作空间", true);
        addBlock(panel, connect, 14, -2);
        addBlock(panel, text("第一次使用柏应？", 18, text, true), 32, -2);
        addBlock(panel, text("请先在自己的服务器部署工作台。已有工作台可直接连接。", 14, muted, false), 6, -2);
        Button setup = button("查看部署教程", false);
        setup.setOnClickListener(view -> startActivity(new Intent(this, SetupActivity.class)));
        addBlock(panel, setup, 12, -2);
        TextView privacyHint = text("连接前，请先阅读隐私政策。", 14, muted, false);
        privacyHint.setGravity(Gravity.CENTER);
        addBlock(panel, privacyHint, 24, -2);
        addProductLinks(panel);
        Runnable submit = () -> {
            WorkspaceOrigin destination = WorkspaceOrigin.parse(input.getText().toString());
            if (destination == null) {
                status.setText(R.string.invalid_workspace);
                input.requestFocus();
                return;
            }
            InputMethodManager keyboard = getSystemService(InputMethodManager.class);
            if (keyboard != null) keyboard.hideSoftInputFromWindow(input.getWindowToken(), 0);
            connect(destination);
        };
        connect.setOnClickListener(view -> submit.run());
        input.setOnEditorActionListener((view, action, event) -> {
            if (action != android.view.inputmethod.EditorInfo.IME_ACTION_DONE) return false;
            submit.run();
            return true;
        });
        input.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        showPanel(panel);
        connectGuide = new NativeGuide(this, null);
        helpButton.setVisibility(View.VISIBLE);
    }

    private void connect(WorkspaceOrigin destination) {
        origin = destination;
        removePanel();
        showLoading();
        createWeb();
        web.loadUrl(origin + "/ledger/#overview");
    }

    private void createWeb() {
        WebView view = new WebView(this);
        web = view;
        WebSettings settings = view.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " BIINMobile/" + BuildConfig.VERSION_NAME);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSaveFormData(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(true);
        view.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false);
        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView source, WebResourceRequest request) {
                return web != source || request.isForMainFrame()
                        && handleNavigation(request.getUrl().toString(), request.hasGesture());
            }

            @Override public void onPageStarted(WebView source, String url, android.graphics.Bitmap icon) {
                if (web != source) return;
                if (origin == null || !origin.workspacePage(url)) {
                    source.stopLoading();
                    showFailure("该链接不属于当前工作空间。");
                    return;
                }
                document++;
                cancelFilePicker();
                bridgeReady = false;
                documentFailed = false;
                failedUrl = "";
                exports.detach();
                showLoading();
            }

            @Override public void onPageFinished(WebView source, String url) {
                if (web == source && origin != null && origin.workspacePage(url)
                        && sameDocumentUrl(url, source.getUrl()) && !documentFailed) verifyDocument(source, url);
            }

            @Override public void onReceivedError(WebView source, WebResourceRequest request, WebResourceError error) {
                if (web == source && request.isForMainFrame()) showFailure("工作空间连接中断，请检查网络和地址。");
            }

            @Override public void onReceivedHttpError(WebView source, WebResourceRequest request, WebResourceResponse response) {
                if (web != source || !request.isForMainFrame()) return;
                int status = response.getStatusCode();
                showFailure(status == 401 || status == 403 ? "当前账号没有访问权限，请重新登录。"
                        : "工作空间暂不可用（HTTP " + status + "）。");
            }

            @Override public void onReceivedSslError(WebView source, SslErrorHandler handler, SslError error) {
                handler.cancel();
                if (web == source && origin != null && origin.contains(error.getUrl())) {
                    showFailure("不能验证工作空间的 HTTPS 证书，请检查服务器配置。");
                }
            }

            @Override public boolean onRenderProcessGone(WebView source, android.webkit.RenderProcessGoneDetail detail) {
                if (web == source) {
                    closeWeb();
                    showFailure("工作空间页面已退出，请重新打开。");
                }
                return true;
            }
        });

        view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView source, ValueCallback<Uri[]> callback, FileChooserParams options) {
                if (web != source || !trustedDocument()) {
                    callback.onReceiveValue(null);
                    return true;
                }
                cancelFilePicker();
                fileCallback = callback;
                pickerWeb = source;
                pickerUrl = source.getUrl();
                pickerDocument = document;
                try { startActivityForResult(options.createIntent(), PICK_FILE); }
                catch (ActivityNotFoundException unavailable) {
                    cancelFilePicker();
                    notice("设备上没有可用的文件选择器。");
                }
                return true;
            }

            @Override public boolean onCreateWindow(WebView source, boolean dialog, boolean gesture, Message message) {
                if (web != source || !gesture || origin == null || !origin.workspacePage(source.getUrl())) return false;
                long initialSession = session;
                WebView popup = new WebView(MainActivity.this);
                popup.getSettings().setAllowFileAccess(false);
                popup.getSettings().setAllowContentAccess(false);
                popup.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView opener, WebResourceRequest request) {
                        if (!request.isForMainFrame()) return true;
                        String url = request.getUrl().toString();
                        if (initialSession == session && web == source) {
                            if (!handleNavigation(url, true)) {
                                if (url.startsWith(origin + "/ledger/api/website/preview?")) {
                                    openPreview(url);
                                } else if (url.startsWith(origin + "/ledger/api/")) {
                                    exports.direct(url, "", "", -1);
                                } else protectDraft(() -> source.loadUrl(url));
                            }
                        }
                        body.post(popup::destroy);
                        return true;
                    }
                });
                ((WebView.WebViewTransport) message.obj).setWebView(popup);
                message.sendToTarget();
                return true;
            }
        });
        view.setDownloadListener((url, userAgent, header, mime, bytes) -> {
            if (web != view || !trustedDocument()) return;
            if (url.startsWith("blob:")) exports.blob(url);
            else exports.direct(url, header, mime, bytes);
        });
        body.addView(view, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private boolean handleNavigation(String url, boolean gesture) {
        if (origin != null && origin.workspacePage(url)) return false;
        if (gesture && WorkspaceOrigin.externalHttps(url)
                && (origin == null || !origin.contains(url))) {
            new AlertDialog.Builder(this).setTitle("在系统浏览器打开链接")
                    .setMessage("此链接将在柏应外打开。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("打开", (dialog, choice) -> {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
                        catch (ActivityNotFoundException failure) { notice("设备上没有可用的浏览器。"); }
                    }).show();
        } else if (gesture) notice("此链接无法在当前工作空间打开。");
        return true;
    }

    private void verifyDocument(WebView source, String url) {
        long loaded = document;
        String same = "location.origin===" + JSONObject.quote(origin.toString());
        String ledgerPath = "['/ledger/','/ledger/index.html'].includes(location.pathname)";
        source.evaluateJavascript("(() => { if (!(" + same + ")) return ''; "
                + "if (" + ledgerPath + "&&window.filmledger&&document.querySelector('#root')) return 'ledger'; "
                + "if (location.pathname==='/ledger/access/'&&document.querySelector('script[src$=\"/access.js\"]')"
                + "&&document.querySelector('input[type=password]')) return 'access'; "
                + "if (location.pathname==='/ledger/portal/'&&document.querySelector('script[src$=\"/portal.js\"]')) return 'portal'; "
                + "return 'other'; })()", result -> {
            if (source != web || loaded != document || documentFailed) return;
            if (bridgeReady) return; // Hash changes are still the same workspace document.
            String page = result == null ? "" : result;
            boolean ledger = page.equals("\"ledger\"");
            boolean access = page.equals("\"access\"");
            boolean portal = page.equals("\"portal\"");
            if (ledger || access || portal) {
                remembered = origin.toString();
                preferences.edit().putString("address", remembered).apply();
            } else if (remembered.isEmpty() && !url.startsWith(origin + "/account/")) {
                showFailure("该地址未提供可识别的柏应登录页面。");
                return;
            }
            failOverlayOff();
            if (!ledger) {
                if (!portal) previousPages.erase();
                navigation.setVisibility(View.GONE);
                return;
            }
            source.evaluateJavascript("if (" + same + " && " + ledgerPath + ") {\n"
                    + bridgeSource + "\n}; Boolean(window.BiinMobile?.request)", installed -> {
                if (source != web || loaded != document || documentFailed || bridgeReady) return;
                bridgeReady = "true".equals(installed);
                navigation.setVisibility(bridgeReady ? View.VISIBLE : View.GONE);
                exports.attach(source, origin, this::trustedDocument, this::printPage);
                if (bridgeReady) {
                    screens = new NativeWorkspace(this, source, origin, this::trustedDocument);
                    screens.tab("overview");
                }
            });
        });
    }

    private static boolean sameDocumentUrl(String first, String second) {
        if (first == null || second == null) return false;
        return first.split("#", 2)[0].equals(second.split("#", 2)[0]);
    }

    private boolean trustedDocument() {
        return web != null && origin != null && origin.ledgerPage(web.getUrl())
                && !documentFailed && bridgeReady;
    }

    boolean openLeadSource(NativeLeadDesk.Route route) {
        if (!trustedDocument() || screens == null || screens.showingWeb()) return false;
        screens.leadPage(route);
        return true;
    }

    void shortcut(String id) {
        if (!trustedDocument()) {
            notice("请先登录工作空间。");
            return;
        }
        WebView source = web;
        long request = ++navigationRequest;
        long loaded = document;
        String quoted = JSONObject.quote(id);
        source.evaluateJavascript("window.BiinMobile && window.BiinMobile.open(" + quoted + ")", opened -> {
            if (!current(source, request, loaded)) return;
            if (!"1".equals(opened)) {
                notice("入口暂不可用。请确认权限，或先处理当前表单。");
                return;
            }
            if (screens != null) screens.webOpened();
            removePanel();
            setHeader("工作台", true, false);
            updateSelected(id);
            waitReady(source, request, loaded, id, 25);
        });
    }

    // projectAction already chose the project and opened its editor in this verified document.
    void showProjectAction() {
        if (!trustedDocument() || screens == null) return;
        navigationRequest++;
        screens.webOpened();
        removePanel();
        setHeader("工作台", true, false);
    }

    private boolean current(WebView source, long request, long loaded) {
        return web == source && navigationRequest == request && document == loaded && trustedDocument();
    }

    private void waitReady(WebView source, long request, long loaded, String id, int attempts) {
        if (!current(source, request, loaded)) return;
        source.evaluateJavascript("window.BiinMobile && window.BiinMobile.ready(" + JSONObject.quote(id) + ")", ready -> {
            if (!current(source, request, loaded)) return;
            if ("1".equals(ready)) {
                updateSelected(id);
            } else if (attempts > 0) {
                body.postDelayed(() -> waitReady(source, request, loaded, id, attempts - 1), 160);
            } else notice("页面尚未就绪。请核对工作台版本和账号权限。");
        });
    }

    private void protectDraft(Runnable action) {
        if (!trustedDocument() || screens != null && !screens.showingWeb()) {
            action.run();
            return;
        }
        WebView source = web;
        long loaded = document;
        source.evaluateJavascript("window.BiinMobile && window.BiinMobile.canLeave()", allowed -> {
            if (web != source || document != loaded || !trustedDocument()) return;
            if ("true".equals(allowed)) action.run();
            else notice("请先完成、保存或关闭当前表单。");
        });
    }

    void updateSelected(String id) {
        currentTab = id;
        boolean listed = false;
        for (String tab : TAB_IDS) if (tab.equals(id)) listed = true;
        for (int i = 0; i < tabs.length; i++) {
            boolean active = TAB_IDS[i].equals(listed ? currentTab : "more");
            tabs[i].setSelected(active);
            tabLabels[i].setTextColor(active ? accent : muted);
            tabIcons[i].setColorFilter(active ? accent : muted);
            tabIcons[i].setBackground(background(active ? accentContainer : android.graphics.Color.TRANSPARENT, dp(20)));
            tabs[i].setBackground(buttonBackground(android.graphics.Color.TRANSPARENT));
        }
    }

    void showMore() {
        if (!trustedDocument()) return;
        LinearLayout panel = panel();
        panel.addView(text(origin.toString(), 14, muted, false));
        group(panel, "快速办理", new String[][]{
                {"quick-entry", "记一笔业务"}, {"reimbursements", "项目报销单"},
                {"tax", "税务提醒"}, {"ai-tasks", "智能任务"}});
        group(panel, "项目与协作", new String[][]{
                {"finance", "资金与收益"}, {"partnerships", "项目合伙与预算"}, {"opc-network", "协作网络"},
                {"planner", "项目规划"}, {"drive", "工作云盘"}});
        group(panel, "客户与合同", new String[][]{
                {"leads", "线索池"}, {"contacts", "往来"}, {"crm", "客户管理"}, {"company-query", "企业查询 · 企查查"},
                {"contracts", "合同"}, {"website", "官网"}});
        group(panel, "财务与人员", new String[][]{
                {"accounts", "账号与权限"}, {"invoices", "发票"}, {"people", "人员"},
                {"assets", "资产"}, {"reports", "财报"}, {"tax-desk", "税务与月结"}});
        group(panel, "工作室与服务", new String[][]{
                {"settings", "设置"},
                {"billing", "服务点与订单"}, {"company-settings", "企业核验与服务来源"}, {"ai-settings", "豆包连接"}});
        group(panel, "版本与帮助", new String[][]{
                {"updates", "版本更新"}, {"guide", "使用指南"}});
        Button support = button("帮助与反馈", false);
        support.setOnClickListener(v -> { if (screens != null) screens.support(); });
        addBlock(panel, support, 16, -2);
        Button workspaces = button("工作空间与退出", false);
        addBlock(panel, workspaces, 16, -2);
        addProductLinks(panel);
        Button full = button("打开完整工作台", false);
        full.setTextSize(13);
        full.setTextColor(muted);
        full.setBackground(buttonBackground(android.graphics.Color.TRANSPARENT));
        full.setOnClickListener(v -> shortcut("overview"));
        addBlock(panel, full, 4, -2);
        workspaces.setOnClickListener(view -> manageWorkspace());
        setHeader("我的", false, false);
        showPanel(panel);
        updateSelected("more");
    }

    private void group(LinearLayout parent, String heading, String[][] items) {
        addBlock(parent, text(heading, 14, accent, true), 20, -2);
        LinearLayout group = column();
        group.setBackground(glass());
        addBlock(parent, group, 8, -2);
        for (String[] item : items) {
            Button button = button(item[1], false);
            button.setTextColor(text);
            button.setBackground(buttonBackground(android.graphics.Color.TRANSPARENT));
            button.setPaddingRelative(dp(16), dp(10), dp(12), dp(10));
            button.setCompoundDrawablesRelativeWithIntrinsicBounds(0, 0, R.drawable.ic_next, 0);
            button.setCompoundDrawableTintList(ColorStateList.valueOf(muted));
            button.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            addBlock(group, button, 0, -2);
            button.setOnClickListener(view -> {
                if (screens != null) screens.open(item[0]);
            });
        }
    }

    private void addProductLinks(LinearLayout panel) {
        LinearLayout links = new LinearLayout(this);
        links.setGravity(Gravity.CENTER);
        for (boolean policy : new boolean[]{false, true}) {
            Button link = button(policy ? "隐私政策" : "关于柏应", false);
            link.setTextSize(14);
            link.setBackground(buttonBackground(android.graphics.Color.TRANSPARENT));
            link.setOnClickListener(v -> ProductInfoActivity.open(this, policy));
            links.addView(link, new LinearLayout.LayoutParams(0, -2, 1));
        }
        addBlock(panel, links, 12, -2);
    }

    private void manageWorkspace() {
        if (busy || origin == null) return;
        protectDraft(() -> new AlertDialog.Builder(this).setTitle(origin.toString())
                .setItems(new String[]{"切换工作空间", "退出登录", "返回工作台", "隐私政策"}, (dialog, choice) -> {
                    if (choice == 2) return;
                    if (choice == 3) {
                        ProductInfoActivity.open(this, true);
                        return;
                    }
                    new AlertDialog.Builder(this).setTitle(choice == 0 ? "切换工作空间" : "退出登录")
                            .setMessage("这会结束当前设备上的工作空间会话。")
                            .setNegativeButton("取消", null)
                            .setPositiveButton("继续", (confirmation, action) -> logout(choice == 0)).show();
                }).show());
    }

    private void logout(boolean switchWorkspace) {
        if (busy || origin == null) return;
        busy = true;
        WorkspaceOrigin previous = origin;
        previousPages.erase();
        String endpoint = previous + "/ledger/auth/logout";
        String cookie = CookieManager.getInstance().getCookie(endpoint);
        showLoading();
        background.execute(() -> {
            boolean ended = cookie == null || cookie.isEmpty();
            if (!ended) {
                HttpsURLConnection connection = null;
                try {
                    connection = (HttpsURLConnection) URI.create(endpoint).toURL().openConnection();
                    connection.setConnectTimeout(8000);
                    connection.setReadTimeout(8000);
                    connection.setInstanceFollowRedirects(false);
                    connection.setRequestMethod("POST");
                    connection.setRequestProperty("Cookie", cookie);
                    connection.setRequestProperty("Origin", previous.toString());
                    connection.setRequestProperty("Content-Type", "application/json");
                    connection.setDoOutput(true);
                    try (java.io.OutputStream stream = connection.getOutputStream()) {
                        stream.write("{}".getBytes(StandardCharsets.UTF_8));
                    }
                    ended = connection.getResponseCode() == 200;
                } catch (Exception unavailable) {
                    ended = false;
                } finally {
                    if (connection != null) connection.disconnect();
                }
            }
            boolean serverEnded = ended;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                closeWeb();
                WebStorage.getInstance().deleteAllData();
                CookieManager.getInstance().removeAllCookies(cleared -> {
                    CookieManager.getInstance().flush();
                    busy = false;
                    if (!serverEnded) notice("已清除本机登录，服务器暂未确认退出。");
                    if (switchWorkspace) {
                        preferences.edit().remove("address").apply();
                        remembered = "";
                        origin = null;
                        failOverlayOff();
                        showConnect("");
                    } else connect(previous);
                });
            });
        });
    }

    private void back() {
        if (busy) return;
        if (screens != null) {
            protectDraft(() -> {
                if (screens != null && !screens.back()) moveTaskToBack(true);
            });
            return;
        }
        if (web == null) {
            finish();
            return;
        }
        protectDraft(() -> {
            if (web.canGoBack() && !origin.ledgerPage(web.getUrl())) web.goBack();
            else if (trustedDocument() && !currentTab.equals("overview")) shortcut("overview");
            else moveTaskToBack(true);
        });
    }

    private void clearScreens() {
        navigationRequest++;
        if (screens != null) screens.close();
        screens = null;
        setHeader(getString(R.string.app_name), false, false);
    }

    void signInAgain() {
        previousPages.erase();
        if (web == null) return;
        notice("登录已过期，请重新登录。");
        showLoading();
        web.reload();
    }

    void openingProject(boolean active) {
        progress.setVisibility(active ? View.VISIBLE : View.INVISIBLE);
    }

    void setHeader(String label, boolean canGoBack, boolean canRefresh) {
        title.setText(label);
        boolean home = label.equals("总览");
        if (screens != null) {
            workspaceButton.setVisibility(canGoBack && !screens.showingWeb() ? View.GONE : View.VISIBLE);
            navigation.setVisibility(label.equals("项目详情") && !screens.showingWeb() ? View.GONE : View.VISIBLE);
        }
        brand.setVisibility(!canGoBack && (home || screens == null) ? View.VISIBLE : View.GONE);
        title.setTextSize(canGoBack ? 18 : 21);
        title.setMaxLines(1);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        backButton.setVisibility(canGoBack ? View.VISIBLE : View.GONE);
        helpButton.setVisibility(screens != null && !screens.showingWeb() ? View.VISIBLE : View.GONE);
        refreshButton.setVisibility(canRefresh ? View.VISIBLE : View.GONE);
        progress.setVisibility(View.INVISIBLE);
    }

    ImageButton helpIcon(Runnable open) {
        ImageButton star = iconButton(R.drawable.ic_star, "页面帮助", open);
        star.clearColorFilter();
        star.setPadding(dp(12), dp(12), dp(12), dp(12));
        star.setScaleType(ImageView.ScaleType.FIT_CENTER);
        star.setLayoutParams(new LinearLayout.LayoutParams(dp(48), dp(48)));
        return star;
    }

    ImageButton iconButton(int icon, String description, Runnable action) {
        ImageButton button = new ImageButton(this);
        button.setImageResource(icon);
        button.setColorFilter(accent);
        button.setContentDescription(description);
        button.setBackground(buttonBackground(android.graphics.Color.TRANSPARENT));
        button.setMinimumWidth(dp(48));
        button.setMinimumHeight(dp(48));
        button.setOnClickListener(view -> action.run());
        return button;
    }

    private void showLoading() {
        clearScreens();
        removePanel();
        progress.setVisibility(View.VISIBLE);
        navigation.setVisibility(View.GONE);
        workspaceButton.setVisibility(origin == null || busy ? View.GONE : View.VISIBLE);
        if (web != null) web.setVisibility(View.INVISIBLE);
    }

    private void failOverlayOff() {
        progress.setVisibility(View.INVISIBLE);
        workspaceButton.setVisibility(origin == null ? View.GONE : View.VISIBLE);
        if (web != null) web.setVisibility(View.VISIBLE);
        removePanel();
    }

    private void showFailure(String message) {
        clearScreens();
        documentFailed = true;
        failedUrl = web == null || web.getUrl() == null ? "" : web.getUrl();
        progress.setVisibility(View.INVISIBLE);
        navigation.setVisibility(View.GONE);
        if (web != null) web.setVisibility(View.INVISIBLE);
        LinearLayout panel = panel();
        panel.addView(text("无法打开工作空间", 23, text, true));
        addBlock(panel, text(message, 15, muted, false), 8, -2);
        Button retry = button("重试", true);
        addBlock(panel, retry, 18, -2);
        retry.setOnClickListener(view -> {
            if (origin == null) showConnect("");
            else if (web == null) connect(origin);
            else {
                String destination = origin.workspacePage(failedUrl) ? failedUrl : origin + "/ledger/#overview";
                failedUrl = "";
                showLoading();
                web.loadUrl(destination);
            }
        });
        Button change = button("切换工作空间", false);
        addBlock(panel, change, 7, -2);
        change.setOnClickListener(view -> logout(true));
        addProductLinks(panel);
        showPanel(panel);
    }

    private void printPage() {
        if (!trustedDocument()) return;
        PrintManager manager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        if (manager == null) {
            notice("此设备暂不支持系统打印。");
            return;
        }
        manager.print(getString(R.string.app_name), web.createPrintDocumentAdapter(getString(R.string.app_name)), null);
    }

    private void openPreview(String url) {
        WebView preview = new WebView(this);
        preview.getSettings().setAllowFileAccess(false);
        preview.getSettings().setAllowContentAccess(false);
        preview.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(preview, false);
        preview.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView source, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                return !url.equals(request.getUrl().toString());
            }
        });
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle("网站预览").setView(preview)
                .setPositiveButton("关闭", null).create();
        dialog.setOnDismissListener(ignored -> preview.destroy());
        dialog.show();
        preview.loadUrl(url);
    }

    private void closeWeb() {
        clearScreens();
        session++;
        document++;
        bridgeReady = false;
        exports.reset();
        cancelFilePicker();
        if (web != null) {
            WebView closing = web;
            web = null;
            closing.stopLoading();
            closing.clearHistory();
            closing.clearCache(true);
            body.removeView(closing);
            closing.destroy();
        }
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(request, permissions, grantResults);
        if (request == NearbyCity.REQUEST && screens != null) screens.locationResult();
    }

    boolean pickLead(NativeLeadIntake owner, Intent intent) {
        if (!trustedDocument() || leadPicker != null || contractPicker != null || fileCallback != null) return false;
        leadPicker = owner;
        try { startActivityForResult(intent,PICK_LEAD); return true; }
        catch (RuntimeException unavailable) { leadPicker = null; return false; }
    }

    void dismissLeadPicker(NativeLeadIntake owner) { if (leadPicker == owner) leadPicker = null; }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (screens != null && LeadMedia.pending() != null) screens.receiveLeadShare();
    }

    boolean pickContract(NativeReview review) {
        if (!trustedDocument() || contractPicker != null) return false;
        contractPicker = review;
        contractDocument = document;
        Intent choose = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/pdf",
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
        try { startActivityForResult(choose, PICK_CONTRACT); return true; }
        catch (android.content.ActivityNotFoundException | SecurityException e) {
            contractPicker = null;
            return false;
        }
    }

    void dismissPicker(NativeReview review) {
        if (contractPicker == review) contractPicker = null;
    }

    @Override protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        if (request == PICK_LEAD) {
            NativeLeadIntake owner = leadPicker;
            leadPicker = null;
            if (owner != null) owner.picked(result == RESULT_OK && trustedDocument(),intent);
            return;
        }
        if (request == PICK_CONTRACT) {
            NativeReview review = contractPicker;
            contractPicker = null;
            if (review != null && trustedDocument() && contractDocument == document)
                review.picked(result == RESULT_OK && intent != null ? intent.getData() : null);
            return;
        }
        if (request == Enrollment.PICK_PHOTO) {
            if (screens != null) screens.picked(result == RESULT_OK && intent != null ? intent.getData() : null);
            return;
        }
        if (request == PICK_FILE && fileCallback != null) {
            ValueCallback<Uri[]> callback = fileCallback;
            fileCallback = null;
            Uri[] selection = WebChromeClient.FileChooserParams.parseResult(result, intent);
            if (!trustedDocument() || pickerWeb != web || pickerDocument != document
                    || !java.util.Objects.equals(pickerUrl, web.getUrl())) selection = null;
            pickerWeb = null;
            pickerUrl = null;
            if (selection != null) {
                for (Uri item : selection) {
                    if (!"content".equals(item.getScheme())) {
                        selection = null;
                        break;
                    }
                }
            }
            callback.onReceiveValue(selection);
        }
        exports.result(request, result, intent);
    }

    private void cancelFilePicker() {
        if (fileCallback != null) {
            ValueCallback<Uri[]> callback = fileCallback;
            fileCallback = null;
            callback.onReceiveValue(null);
        }
        pickerWeb = null;
        pickerUrl = null;
    }

    @Override public void onBackPressed() {
        back();
    }

    @Override protected void onStop() {
        if (screens != null) screens.suspend();
        super.onStop();
    }

    @Override protected void onStart() {
        super.onStart();
        if (screens != null) screens.resume();
    }

    @Override protected void onDestroy() {
        if (connectGuide != null) connectGuide.close();
        closeWeb();
        background.shutdownNow();
        super.onDestroy();
    }

    void runBackground(Runnable action) { background.execute(action); }

    void notice(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    ScrollView showPanel(LinearLayout content) {
        removePanel();
        navigationRequest++;
        if (web != null) {
            web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            web.setAlpha(0f);
            web.clearFocus();
        }
        GradientDrawable fade = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{canvas, (canvas & 0xffffff) | 0xfa000000, (canvas & 0xffffff) | 0xe8000000});
        fade.setAlpha(0);
        header.setBackground(fade);
        ScrollView scroll = new ScrollView(this) {
            @Override protected void onScrollChanged(int x, int y, int oldX, int oldY) {
                super.onScrollChanged(x, y, oldX, oldY);
                fade.setAlpha(Math.min(255, Math.max(0, y * 255 / dp(38))));
            }
        };
        scroll.setFocusableInTouchMode(true);
        scroll.setClickable(true);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        content.setBackground(null);
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
        body.addView(scroll, new FrameLayout.LayoutParams(-1, -1));
        sheet = scroll;
        framePanel();
        scroll.requestFocus();
        return scroll;
    }

    void floatOver(ScrollView owner, View actions, boolean fab) {
        if (sheet != owner) return;
        floating = actions;
        actions.setElevation(dp(fab ? 6 : 4));
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(fab ? dp(58) : -1,
                fab ? dp(58) : -2, Gravity.BOTTOM | Gravity.END);
        int margin = dp(fab ? 20 : 14);
        params.setMargins(margin, 0, margin, margin);
        owner.setClipToPadding(false);
        actions.addOnLayoutChangeListener((v, l, t, r, b, oldL, oldT, oldR, oldB) -> {
            // Include the measured action bar at the end of the scroll range, even with large type.
            if (owner != sheet) return;
            floatingSpace = b - t + margin * 2;
            framePanel();
        });
        body.addView(actions, params);
    }

    private void removePanel() {
        if (connectGuide != null) connectGuide.close();
        connectGuide = null;
        if (floating != null) body.removeView(floating);
        floating = null;
        floatingSpace = 0;
        header.setBackground(null);
        if (sheet == null) return;
        body.removeView(sheet);
        sheet = null;
        if (web != null) {
            web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
            web.setAlpha(1f);
        }
    }

    LinearLayout panel() { return panel(16); }

    LinearLayout panel(int horizontalMargin) {
        LinearLayout panel = new LinearLayout(this) {
            @Override protected void onMeasure(int widthSpec, int heightSpec) {
                // Apply the maximum reading width before measuring children, including on rotation.
                int margin = Math.max(dp(horizontalMargin), (MeasureSpec.getSize(widthSpec) - dp(720)) / 2);
                if (getPaddingLeft() != margin) setPadding(margin, dp(10), margin, dp(28));
                super.onMeasure(widthSpec, heightSpec);
            }
        };
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackground(TodayHeader.dawn(this));
        return panel;
    }

    LinearLayout column() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        return column;
    }

    TextView text(String value, int size, int color, boolean bold) {
        TextView label = new TextView(this);
        label.setText(value);
        label.setTextColor(color);
        label.setTextSize(size);
        if (bold) label.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return label;
    }

    Button button(String label, boolean primary) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setAllCaps(false);
        button.setText(label);
        button.setTextColor(primary ? onAction : accent);
        button.setTextSize(15);
        button.setMinHeight(dp(48));
        button.setBackground(primary ? actionBackground(24) : buttonBackground(surface));
        return button;
    }

    GradientDrawable glass() {
        GradientDrawable card = new GradientDrawable(GradientDrawable.Orientation.TR_BL,
                new int[]{getColor(R.color.home_tint), surface, surface});
        card.setCornerRadius(dp(22));
        card.setAlpha(243);
        return card;
    }

    GradientDrawable floatingGlass() {
        GradientDrawable result = glass();
        result.setCornerRadius(dp(36));
        result.setAlpha(239);
        result.setStroke(1, (surface & 0x00ffffff) | 0xfa000000);
        return result;
    }

    RippleDrawable actionBackground(int radius) {
        GradientDrawable gradient = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{getColor(R.color.lead_start), getColor(R.color.lead_end)});
        gradient.setCornerRadius(dp(radius));
        return new RippleDrawable(ColorStateList.valueOf(0x33ffffff), gradient, null);
    }

    RippleDrawable buttonBackground(int color) {
        return new RippleDrawable(ColorStateList.valueOf((accent & 0x00ffffff) | 0x2a000000),
                color == surface ? glass() : background(color, dp(18)),
                background(android.graphics.Color.WHITE, dp(color == surface ? 22 : 18)));
    }

    void addBlock(LinearLayout parent, View view, int spacing, int height) {
        LinearLayout.LayoutParams position = new LinearLayout.LayoutParams(-1, height < 0 ? height : dp(height));
        position.topMargin = dp(spacing);
        parent.addView(view, position);
    }

    static GradientDrawable background(int color, int corner) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(corner);
        return drawable;
    }

    int dp(int dp) {
        return Math.round(dp * getResources().getDisplayMetrics().density);
    }
}
