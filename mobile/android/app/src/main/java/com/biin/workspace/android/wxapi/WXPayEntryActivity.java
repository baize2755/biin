package com.biin.workspace.android.wxapi;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

import com.biin.workspace.android.BuildConfig;
import com.tencent.mm.opensdk.modelbase.BaseReq;
import com.tencent.mm.opensdk.modelbase.BaseResp;
import com.tencent.mm.opensdk.openapi.IWXAPIEventHandler;
import com.tencent.mm.opensdk.openapi.WXAPIFactory;

/** Untrusted exported entry. Returning to the desk only causes a server-side order lookup. */
public final class WXPayEntryActivity extends Activity implements IWXAPIEventHandler {
    @Override protected void onCreate(Bundle state) { super.onCreate(state); handle(getIntent()); }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); handle(intent); }
    private void handle(Intent intent) {
        try {
            if (!BuildConfig.WECHAT_APP_ID.isEmpty() && intent != null) {
                WXAPIFactory.createWXAPI(this, BuildConfig.WECHAT_APP_ID, true).handleIntent(intent, this);
            }
        } catch (RuntimeException ignored) {
            // Never grant access, launch links or use callback data.
        } finally { finish(); }
    }
    @Override public void onReq(BaseReq request) { finish(); }
    @Override public void onResp(BaseResp response) { finish(); }
}
