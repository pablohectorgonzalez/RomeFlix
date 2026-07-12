package com.romeflix.tv

import android.app.Application
import com.romeflix.tv.di.AppContainer

/**
 * Application entry point. Owns the single [AppContainer] (manual DI root); the
 * activity and view models read their dependencies from it.
 */
class RomeFlixApp : Application() {

    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}
