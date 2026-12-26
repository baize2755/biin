package com.biin.workspace.android;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.YearMonth;
import java.util.concurrent.atomic.AtomicReference;

import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

import static com.biin.workspace.android.Screen.idle;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "zh-rCN-w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class PreviousPagesTest {
    // Synthetic key lifecycle for the JVM. Real AES-GCM, files, bridge and native views.
    private static final class FixtureKeys implements PreviousPages.Keys {
        SecretKey key;
        int reads;
        @Override public SecretKey get(boolean create) throws Exception {
            reads++;
            if (create && key == null) key = KeyGenerator.getInstance("AES").generateKey();
            return key;
        }
        @Override public void delete() { key = null; }
    }
    private final FixtureKeys keys = new FixtureKeys();
    private final String overview = "overview:" + YearMonth.from(WorkspaceDates.today());
    private long now = System.currentTimeMillis();
    private File path;
    private MainActivity host;
    private SyntheticWebView web;
    private Screen screen;
    private String scope;

    private PreviousPages pages() { return new PreviousPages(path, keys, Runnable::run, () -> now); }

    @Before public void setup() throws Exception {
        host = Robolectric.buildActivity(MainActivity.class).setup().get();
        path = new File(host.getNoBackupFilesDir(), "test-pages");
        host.previousPages = pages();
        screen = new Screen(host);
        web = new SyntheticWebView(host);
        scope = web.fixture.getJSONObject("cacheIdentity").getString("cacheScope");
    }

    private JSONObject synthetic(String title) throws Exception {
        return new JSONObject().put("ok", true).put("cacheScope", scope).put("title", title)
                .put("canWrite", true).put("revision", 111).put("base64", "private")
                .put("items", new JSONArray().put(new JSONObject().put("title", "组内日程")
                        .put("note", "private").put("previewId", "secret")));
    }

    private PreviousPages.Saved read(String key, String identity) {
        var result = new AtomicReference<PreviousPages.Saved>();
        pages().restore(identity, key, result::set);
        idle();
        return result.get();
    }

    @Test public void relaunchWaitsForIdentityThenShowsReadOnlySnapshotBeforeNetwork() throws Exception {
        JSONObject old = new JSONObject(web.fixture.getJSONObject("overview").toString());
        old.put("date", WorkspaceDates.today().minusDays(1).toString());
        old.getJSONArray("metrics").getJSONObject(0).put("label", "上次实收");
        now -= 24 * 60 * 60_000L;
        pages().save(overview, old);
        assertTrue(path.isFile());
        now += 24 * 60 * 60_000L;
        keys.reads = 0;
        web.holdNext = "overview";
        web.holdIdentity = true;
        idle();
        assertEquals(1, web.identityCalls);
        assertEquals(0, keys.reads);
        assertFalse(screen.texts().contains("上次实收"));
        web.holdIdentity = false;
        idle();
        assertTrue(screen.texts().contains("上次实收"));
        assertTrue(screen.texts().stream().anyMatch(text -> text.contains("的数据 · 正在更新")));
        assertFalse(screen.texts().contains("记线索"));
        assertFalse(screen.texts().contains("今天暂无安排"));
        assertTrue(web.mutations.isEmpty());
        web.holdNext = null;
        idle();
        assertTrue(screen.texts().contains("本月客户实收"));
        assertFalse(screen.texts().contains("上次实收"));
    }

    @Test public void deniedIdentityErasesFilesAndDoesNotDelayLiveRequest() throws Exception {
        pages().save(overview, synthetic("old"));
        web.holdNext = "overview";
        web.fixture.getJSONObject("cacheIdentity").put("ok", false).put("status", 401);
        idle();
        assertFalse(path.exists());
        assertNull(keys.key);
        assertFalse(screen.texts().contains("old"));
        web.holdNext = null;
        idle();
        assertTrue(screen.texts().contains("本月客户实收"));
    }

    @Test public void slowIdentityCannotOverwriteLiveResultOrBlockFirstLoad() throws Exception {
        JSONObject old = new JSONObject(web.fixture.getJSONObject("overview").toString());
        old.getJSONArray("metrics").getJSONObject(0).put("label", "旧页");
        pages().save(overview, old);
        web.holdIdentity = true;
        idle();
        assertTrue(screen.texts().contains("本月客户实收"));
        web.holdIdentity = false;
        idle();
        assertFalse(screen.texts().contains("旧页"));
        assertTrue(screen.texts().contains("本月客户实收"));
    }

    @Test public void nextDayCalendarRetainedOnTimeoutAndErasedOnPermissionLoss() throws Exception {
        idle();
        pages().save("calendar", web.fixture.getJSONObject("calendar"));
        now += 24 * 60 * 60_000L;
        web.holdNext = "calendar";
        screen.click("日历");
        assertTrue(screen.texts().contains("客户提案沟通"));
        assertFalse(screen.texts().contains("添加个人日程"));
        web.failNext(503, "超时");
        web.holdNext = null;
        idle();
        assertTrue(screen.texts().stream().anyMatch(label -> label.contains("更新失败")));
        assertTrue(screen.texts().contains("客户提案沟通"));
        web.failNext(403, "权限已移除");
        screen.click("刷新");
        assertFalse(path.exists());
        assertFalse(screen.texts().contains("客户提案沟通"));
    }

    @Test public void diskIsEncryptedBoundToScopeAndContainsOnlySummaries() throws Exception {
        idle();
        PreviousPages store = pages();
        store.save("project:alpha", synthetic("RESTRICTED-PROJECT-DETAILS"));
        String bytes = new String(Files.readAllBytes(path.toPath()), StandardCharsets.ISO_8859_1);
        assertFalse(bytes.contains(scope));
        assertFalse(bytes.contains("RESTRICTED-PROJECT-DETAILS"));
        assertFalse(bytes.contains("project:alpha"));
        assertNull(read("project:other", scope));
        JSONObject restored = read("project:alpha", scope).data;
        assertEquals("RESTRICTED-PROJECT-DETAILS", restored.getString("title"));
        assertFalse(restored.has("revision"));
        assertFalse(restored.has("canWrite"));
        assertFalse(restored.has("base64"));
        assertFalse(restored.toString().contains("private"));
        assertFalse(restored.toString().contains("previewId"));
        assertNull(read("project:alpha", "a".repeat(64)));
        assertFalse(path.exists());
        assertNull(read("project:alpha", scope));
    }

    @Test public void integrityAgeClockAndLogoutFailClosed() throws Exception {
        idle();
        PreviousPages store = pages();
        store.save("calendar", synthetic("日程"));
        byte[] bytes = Files.readAllBytes(path.toPath());
        bytes[bytes.length - 1] ^= 1;
        Files.write(path.toPath(), bytes);
        assertNull(read("calendar", scope));
        assertFalse(path.exists());
        store.save("calendar", synthetic("明天"));
        now -= 1;
        assertNull(read("calendar", scope));
        store.save("calendar", synthetic("三天前"));
        now += PreviousPages.MAX_AGE;
        assertNull(read("calendar", scope));
        store.save("calendar", synthetic("账号退出"));
        store.erase();
        assertFalse(path.exists());
        assertNull(keys.key);
        store.save("thumbnail", synthetic("图片"));
        assertFalse(path.exists());
    }
}
