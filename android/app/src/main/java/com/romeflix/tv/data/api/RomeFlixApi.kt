package com.romeflix.tv.data.api

import com.romeflix.tv.core.CreateProfileRequest
import com.romeflix.tv.core.ItemDetail
import com.romeflix.tv.core.LibraryResponse
import com.romeflix.tv.core.MeshIdentity
import com.romeflix.tv.core.MeshPeer
import com.romeflix.tv.core.MeshShare
import com.romeflix.tv.core.MeshStatus
import com.romeflix.tv.core.OkResponse
import com.romeflix.tv.core.Profile
import com.romeflix.tv.core.ProfilesResponse
import com.romeflix.tv.core.ProgressEntry
import com.romeflix.tv.core.ProgressUpdate
import com.romeflix.tv.core.RenameNodeRequest
import com.romeflix.tv.core.SearchResponse
import com.romeflix.tv.core.ShowDetail
import com.romeflix.tv.core.StartedResponse
import com.romeflix.tv.core.Status
import com.romeflix.tv.core.AddPeerRequest
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.HEAD
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Retrofit binding for the RomeFlix REST API, mounted under `/api`
 * (server/src/api.js). The Retrofit base URL ends in `/api/`; every path below
 * is relative to it. Shared request/response shapes come from `core/`.
 *
 * The byte stream (GET /stream/:id) and artwork (thumb/poster/backdrop) are NOT
 * declared here — ExoPlayer and Coil fetch those URLs directly (see [MediaUrls]).
 * Only [streamHead] touches /stream, to read `X-RomeFlix-Mode`.
 *
 * `:id` accepts a 12-hex local id or a `mesh:<node8>:<shareId>` remote id; the
 * latter contains colons, so those paths use `encoded = true` to preserve them.
 */
interface RomeFlixApi {

    /* ---------------- status & scan ---------------- */

    @GET("status")
    suspend fun status(): Status

    @POST("scan")
    suspend fun scan(): StartedResponse

    /* ---------------- library, items, shows, search ---------------- */

    @GET("library")
    suspend fun library(@Query("profile") profile: String? = null): LibraryResponse

    @GET("items/{id}")
    suspend fun item(
        @Path("id", encoded = true) id: String,
        @Query("profile") profile: String? = null
    ): ItemDetail

    @GET("shows/{slug}")
    suspend fun show(@Path("slug") slug: String): ShowDetail

    @GET("search")
    suspend fun search(@Query("q") query: String): SearchResponse

    /**
     * HEAD probe to read `X-RomeFlix-Mode` without pulling the body. `start` and
     * `quality` mirror the real playback request so the server reports the mode
     * it would actually use.
     */
    @HEAD("stream/{id}")
    suspend fun streamHead(
        @Path("id", encoded = true) id: String,
        @Query("start") start: Long? = null,
        @Query("quality") quality: String? = null
    ): Response<Void>

    /* ---------------- profiles ---------------- */

    @GET("profiles")
    suspend fun profiles(): ProfilesResponse

    @POST("profiles")
    suspend fun createProfile(@Body body: CreateProfileRequest): Profile

    @DELETE("profiles/{id}")
    suspend fun deleteProfile(@Path("id") id: String): OkResponse

    /* ---------------- progress ---------------- */

    @GET("progress")
    suspend fun progress(@Query("profile") profile: String): Map<String, ProgressEntry>

    @POST("progress")
    suspend fun postProgress(@Body body: ProgressUpdate): OkResponse

    /* ---------------- metadata (TMDB / AniList) ---------------- */

    @POST("metadata/refresh")
    suspend fun refreshMetadata(@Body body: MetadataRefreshRequest): StartedResponse

    @POST("metadata/enabled")
    suspend fun setMetadataEnabled(@Body body: MetadataEnabledRequest): OkResponse

    @GET("items/{id}/matches")
    suspend fun matches(
        @Path("id") id: String,
        @Query("q") query: String? = null
    ): MatchesResponse

    @POST("items/{id}/metadata")
    suspend fun setMetadata(
        @Path("id") id: String,
        @Body body: SetMetadataRequest
    ): SetMetadataResponse

    /* ---------------- mesh management (Pi companion proxy) ---------------- */

    @GET("mesh/status")
    suspend fun meshStatus(): MeshStatus

    @GET("mesh/identity")
    suspend fun meshIdentity(): MeshIdentity

    @POST("mesh/identity")
    suspend fun renameMeshNode(@Body body: RenameNodeRequest): MeshIdentity

    @GET("mesh/peers")
    suspend fun meshPeers(): List<MeshPeer>

    @POST("mesh/peers")
    suspend fun addMeshPeer(@Body body: AddPeerRequest): MeshPeer

    @DELETE("mesh/peers/{node8}")
    suspend fun removeMeshPeer(@Path("node8") node8: String): OkResponse

    @POST("mesh/peers/{node8}/refresh")
    suspend fun refreshMeshPeer(@Path("node8") node8: String): MeshPeer

    @GET("mesh/shares")
    suspend fun meshShares(): List<MeshShare>

    @POST("mesh/shares")
    suspend fun addMeshShare(@Body body: ShareItemRequest): MeshShare

    @DELETE("mesh/shares/{shareId}")
    suspend fun removeMeshShare(@Path("shareId") shareId: String): OkResponse
}
