package com.romeflix.tv.core

import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration

/**
 * The two UI shells the single APK can present. [MainActivity] resolves one at
 * startup and mounts either ui/tv (D-pad, androidx.tv) or ui/phone (touch).
 */
enum class FormFactor {
    /** Android TV / set-top box — remote-control navigation. */
    TV,

    /** Phone or tablet — touch navigation. */
    PHONE;

    val isTv: Boolean get() = this == TV
}

object FormFactorDetector {

    /**
     * Detect the form factor. TV is chosen when the UI mode reports a television,
     * or the device advertises the Leanback feature, or it has no touchscreen —
     * covering older Android TV boxes that don't all set every signal.
     */
    fun detect(context: Context): FormFactor {
        val uiModeManager = context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        if (uiModeManager?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION) {
            return FormFactor.TV
        }
        val pm = context.packageManager
        val leanback = pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK) ||
            pm.hasSystemFeature("android.software.leanback_only")
        if (leanback) return FormFactor.TV
        if (!pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN)) return FormFactor.TV
        return FormFactor.PHONE
    }
}
