package com.romeflix.tv.data.api

import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import java.util.concurrent.ConcurrentHashMap

/**
 * Builds (and caches) a [RomeFlixApi] bound to a given server. Constructed once
 * by AppContainer with the shared [OkHttpClient] and [Json]; each distinct
 * server base URL gets one Retrofit instance, reused across calls.
 *
 * A "base URL" may arrive as a bare origin ("http://192.168.1.20[:80]") or as an
 * API base ("http://192.168.1.20/api" / ".../api/") — both TvServer.baseUrl and
 * SavedServer.apiBaseUrl are seen in the tree — so it is normalised to
 * "…/api/" (see [MediaUrls.apiBase]) before Retrofit uses it.
 */
class ApiFactory(
    private val httpClient: OkHttpClient,
    private val json: Json
) {

    private val converterFactory =
        json.asConverterFactory("application/json".toMediaType())

    private val services = ConcurrentHashMap<String, RomeFlixApi>()

    /** A [RomeFlixApi] for [baseUrl], created on first use and cached thereafter. */
    fun create(baseUrl: String): RomeFlixApi {
        val apiBase = MediaUrls.apiBase(baseUrl)
        return services.getOrPut(apiBase) {
            Retrofit.Builder()
                .baseUrl(apiBase)
                .client(httpClient)
                .addConverterFactory(converterFactory)
                .build()
                .create(RomeFlixApi::class.java)
        }
    }
}
