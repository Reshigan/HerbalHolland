package com.herbalholland.rep;

import com.google.androidbrowserhelper.locationdelegation.LocationDelegationExtraCommandHandler;

// Chrome runs the rep app; when the web app asks for the phone's position (check-in and check-out), Chrome asks this
// service, and the Android location permission is asked for and held by this app, not by Chrome.
public class DelegationService extends com.google.androidbrowserhelper.trusted.DelegationService {
    @Override
    public void onCreate() {
        super.onCreate();
        registerExtraCommandHandler(new LocationDelegationExtraCommandHandler());
    }
}
