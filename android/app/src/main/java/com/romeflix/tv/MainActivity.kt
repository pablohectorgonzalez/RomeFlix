package com.romeflix.tv

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import com.romeflix.tv.core.FormFactor
import com.romeflix.tv.core.FormFactorDetector
import com.romeflix.tv.ui.phone.PhoneApp
import com.romeflix.tv.ui.tv.TvApp

/**
 * Single activity for both form factors. It resolves the form factor once and
 * mounts the matching Compose shell: ui/tv (D-pad, androidx.tv) for a television,
 * ui/phone (touch) otherwise. Both shells are fed the shared [AppContainer] — the
 * TV shell consumes it as a [com.romeflix.tv.ui.tv.TvDependencies], which
 * AppContainer implements.
 */
class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val container = (application as RomeFlixApp).container

        setContent {
            when (FormFactorDetector.detect(this)) {
                FormFactor.TV -> TvApp(dependencies = container)
                FormFactor.PHONE -> PhoneApp(container = container)
            }
        }
    }
}
