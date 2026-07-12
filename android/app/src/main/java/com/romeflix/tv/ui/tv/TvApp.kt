package com.romeflix.tv.ui.tv

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import androidx.navigation.compose.rememberNavController
import com.romeflix.tv.ui.tv.components.TvLoadingScreen
import com.romeflix.tv.ui.tv.navigation.TvDestinations
import com.romeflix.tv.ui.tv.navigation.TvNavGraph
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors
import com.romeflix.tv.ui.tv.theme.RomeFlixTvTheme
import kotlinx.coroutines.flow.first

/**
 * Root of the Android TV experience. `MainActivity` (scaffolding) detects the
 * TV form factor and calls this with an [AppContainer]-backed [TvDependencies].
 *
 * The start destination is decided once from persisted state: no server →
 * onboarding, server but no profile → profile picker, otherwise Home.
 */
@Composable
fun TvApp(dependencies: TvDependencies) {
    CompositionLocalProvider(LocalTvDependencies provides dependencies) {
        RomeFlixTvTheme {
            val startDestination by produceState<String?>(initialValue = null, dependencies) {
                val server = dependencies.activeServer().first()
                val profile = dependencies.activeProfileId().first()
                value = when {
                    server == null -> TvDestinations.SERVERS
                    profile == null -> TvDestinations.PROFILES
                    else -> TvDestinations.HOME
                }
            }

            val destination = startDestination
            if (destination == null) {
                Box(Modifier.fillMaxSize().background(RomeFlixTvColors.Background)) {
                    TvLoadingScreen()
                }
            } else {
                val navController = rememberNavController()
                TvNavGraph(navController = navController, startDestination = destination)
            }
        }
    }
}
