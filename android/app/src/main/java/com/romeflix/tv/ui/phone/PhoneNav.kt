package com.romeflix.tv.ui.phone

import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.ui.phone.detail.DetailScreen
import com.romeflix.tv.ui.phone.home.HomeScreen
import com.romeflix.tv.ui.phone.mesh.MeshCatalogScreen
import com.romeflix.tv.ui.phone.player.PlayerScreen
import com.romeflix.tv.ui.phone.profiles.ProfilesScreen
import com.romeflix.tv.ui.phone.search.SearchScreen
import com.romeflix.tv.ui.phone.servers.ServersScreen
import com.romeflix.tv.ui.phone.settings.SettingsScreen
import com.romeflix.tv.ui.theme.RomeFlixTheme

/** Route names and builders for the phone/tablet navigation graph. */
object PhoneRoutes {
    const val SERVERS = "servers"
    const val PROFILES = "profiles"
    const val MESH = "mesh"
    const val HOME = "home"
    const val SEARCH = "search"
    const val SETTINGS = "settings"
    const val DETAIL = "detail?id={id}"
    const val PLAYER = "player?id={id}&start={start}"

    fun detail(id: String): String = "detail?id=${Uri.encode(id)}"
    fun player(id: String, startSeconds: Double = 0.0): String =
        "player?id=${Uri.encode(id)}&start=$startSeconds"
}

/**
 * Phone/tablet entry point. Owns the Navigation-Compose graph and threads the
 * manual-DI [AppContainer] into every screen. Wrapped in [RomeFlixTheme] so the
 * whole touch UI shares the dark palette.
 */
@Composable
fun PhoneApp(container: AppContainer) {
    RomeFlixTheme {
        val navController = rememberNavController()
        PhoneNavHost(navController, container)
    }
}

@Composable
private fun PhoneNavHost(navController: NavHostController, container: AppContainer) {
    NavHost(navController = navController, startDestination = PhoneRoutes.SERVERS) {

        composable(PhoneRoutes.SERVERS) {
            ServersScreen(
                container = container,
                onConnected = {
                    navController.navigate(PhoneRoutes.PROFILES) {
                        launchSingleTop = true
                    }
                },
                onP2pConnected = {
                    navController.navigate(PhoneRoutes.MESH) { launchSingleTop = true }
                },
            )
        }

        composable(PhoneRoutes.MESH) {
            MeshCatalogScreen(
                container = container,
                onPlay = { id -> navController.navigate(PhoneRoutes.player(id)) },
                onBack = { navController.popBackStack() },
            )
        }

        composable(PhoneRoutes.PROFILES) {
            ProfilesScreen(
                container = container,
                onProfileChosen = {
                    navController.navigate(PhoneRoutes.HOME) {
                        popUpTo(PhoneRoutes.SERVERS) { inclusive = true }
                        launchSingleTop = true
                    }
                },
                onBack = { navController.popBackStack() },
            )
        }

        composable(PhoneRoutes.HOME) {
            HomeScreen(
                container = container,
                onOpenItem = { id -> navController.navigate(PhoneRoutes.detail(id)) },
                onOpenSearch = { navController.navigate(PhoneRoutes.SEARCH) },
                onOpenSettings = { navController.navigate(PhoneRoutes.SETTINGS) },
                onSwitchProfile = { navController.navigate(PhoneRoutes.PROFILES) },
            )
        }

        composable(
            route = PhoneRoutes.DETAIL,
            arguments = listOf(navArgument("id") { type = NavType.StringType; defaultValue = "" }),
        ) { entry ->
            val id = Uri.decode(entry.arguments?.getString("id").orEmpty())
            DetailScreen(
                container = container,
                itemId = id,
                onPlay = { playId, start -> navController.navigate(PhoneRoutes.player(playId, start)) },
                onOpenItem = { openId -> navController.navigate(PhoneRoutes.detail(openId)) },
                onBack = { navController.popBackStack() },
            )
        }

        composable(
            route = PhoneRoutes.PLAYER,
            arguments = listOf(
                navArgument("id") { type = NavType.StringType; defaultValue = "" },
                navArgument("start") { type = NavType.StringType; defaultValue = "0.0" },
            ),
        ) { entry ->
            val id = Uri.decode(entry.arguments?.getString("id").orEmpty())
            val start = entry.arguments?.getString("start")?.toDoubleOrNull() ?: 0.0
            PlayerScreen(
                container = container,
                itemId = id,
                startSeconds = start,
                onBack = { navController.popBackStack() },
            )
        }

        composable(PhoneRoutes.SEARCH) {
            SearchScreen(
                container = container,
                onOpenItem = { id -> navController.navigate(PhoneRoutes.detail(id)) },
                onBack = { navController.popBackStack() },
            )
        }

        composable(PhoneRoutes.SETTINGS) {
            SettingsScreen(
                container = container,
                onManageServers = {
                    navController.navigate(PhoneRoutes.SERVERS) { launchSingleTop = true }
                },
                onBack = { navController.popBackStack() },
            )
        }
    }
}
