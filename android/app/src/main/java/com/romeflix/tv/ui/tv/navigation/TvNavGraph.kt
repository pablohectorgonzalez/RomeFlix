package com.romeflix.tv.ui.tv.navigation

import androidx.compose.runtime.Composable
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import com.romeflix.tv.ui.tv.screens.DetailRoute
import com.romeflix.tv.ui.tv.screens.HomeRoute
import com.romeflix.tv.ui.tv.screens.PlayerRoute
import com.romeflix.tv.ui.tv.screens.ProfilesRoute
import com.romeflix.tv.ui.tv.screens.SearchRoute
import com.romeflix.tv.ui.tv.screens.ServersRoute
import com.romeflix.tv.ui.tv.screens.SettingsRoute

/**
 * The TV navigation graph. Onboarding (servers → profiles) resets the back
 * stack when it reaches Home, so Back from Home exits the app rather than
 * looping through onboarding.
 */
@Composable
fun TvNavGraph(
    navController: NavHostController,
    startDestination: String,
) {
    fun resetTo(route: String) {
        navController.navigate(route) {
            popUpTo(navController.graph.findStartDestination().id) { inclusive = true }
            launchSingleTop = true
        }
    }

    NavHost(navController = navController, startDestination = startDestination) {

        composable(TvDestinations.SERVERS) {
            ServersRoute(
                onServerSelected = { navController.navigate(TvDestinations.PROFILES) },
            )
        }

        composable(TvDestinations.PROFILES) {
            ProfilesRoute(
                onProfileSelected = { resetTo(TvDestinations.HOME) },
            )
        }

        composable(TvDestinations.HOME) {
            HomeRoute(
                onOpenItem = { id -> navController.navigate(TvDestinations.detail(id)) },
                onOpenSearch = { navController.navigate(TvDestinations.SEARCH) },
                onOpenSettings = { navController.navigate(TvDestinations.SETTINGS) },
                onSwitchProfile = { navController.navigate(TvDestinations.PROFILES) },
            )
        }

        composable(
            route = TvDestinations.DETAIL_ROUTE,
            arguments = listOf(navArgument(TvDestinations.ARG_ITEM_ID) { type = NavType.StringType }),
        ) { entry ->
            val itemId = entry.arguments?.getString(TvDestinations.ARG_ITEM_ID).orEmpty()
            DetailRoute(
                itemId = itemId,
                onPlay = { id, start -> navController.navigate(TvDestinations.player(id, start)) },
            )
        }

        composable(
            route = TvDestinations.PLAYER_ROUTE,
            arguments = listOf(
                navArgument(TvDestinations.ARG_ITEM_ID) { type = NavType.StringType },
                navArgument(TvDestinations.ARG_START) {
                    type = NavType.StringType
                    defaultValue = "0.0"
                },
            ),
        ) { entry ->
            val itemId = entry.arguments?.getString(TvDestinations.ARG_ITEM_ID).orEmpty()
            val start = entry.arguments?.getString(TvDestinations.ARG_START)?.toDoubleOrNull() ?: 0.0
            PlayerRoute(
                itemId = itemId,
                startSeconds = start,
                onBack = { navController.popBackStack() },
            )
        }

        composable(TvDestinations.SEARCH) {
            SearchRoute(
                onOpenItem = { id -> navController.navigate(TvDestinations.detail(id)) },
            )
        }

        composable(TvDestinations.SETTINGS) {
            SettingsRoute(
                onGoProfiles = { navController.navigate(TvDestinations.PROFILES) },
                onGoServers = { resetTo(TvDestinations.SERVERS) },
                onManageServers = { navController.navigate(TvDestinations.SERVERS) },
            )
        }
    }
}
