package com.herbalholland.app;

// A link that opens the app (/club, /stores, a friend's invitation) goes through /api/app?src=play like the launcher
// icon does, so the Rewards-only cookie is set even when the link is the first thing the app ever opens.
import android.net.Uri;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

public class RewardsActivity extends LauncherActivity {
    @Override
    protected Uri getLaunchingUrl() {
        Uri link = getIntent().getData();
        if (link == null) return super.getLaunchingUrl();
        String next = link.getEncodedPath() + (link.getEncodedQuery() == null ? "" : "?" + link.getEncodedQuery());
        return new Uri.Builder().scheme("https").encodedAuthority(link.getEncodedAuthority()).path("/api/app")
            .appendQueryParameter("src", "play").appendQueryParameter("next", next).build();
    }
}
