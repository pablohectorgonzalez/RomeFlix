package com.romeflix.tv.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import coil.compose.AsyncImagePainter
import coil.request.ImageRequest
import com.romeflix.tv.ui.theme.RfxOnSurfaceFaint
import com.romeflix.tv.ui.theme.RfxSurfaceElevated

/**
 * Poster/thumbnail image loaded with Coil. On loading or error it degrades to a
 * flat surface with the title initials, so a missing poster never leaves a hole
 * in a row. The caller supplies an already-resolved absolute URL (built by the
 * data layer's URL helpers) so ui/common stays decoupled from the repositories.
 */
@Composable
fun PosterImage(
    url: String?,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    fallbackTitle: String? = null,
    contentScale: ContentScale = ContentScale.Crop,
) {
    var failed by remember(url) { mutableStateOf(false) }
    Box(modifier.background(RfxSurfaceElevated), contentAlignment = Alignment.Center) {
        if (url != null && !failed) {
            AsyncImage(
                model = ImageRequest.Builder(androidx.compose.ui.platform.LocalContext.current)
                    .data(url)
                    .crossfade(true)
                    .build(),
                contentDescription = contentDescription,
                contentScale = contentScale,
                modifier = Modifier.fillMaxSize(),
                onState = { state -> failed = state is AsyncImagePainter.State.Error },
            )
        } else {
            Text(
                text = initials(fallbackTitle ?: contentDescription),
                color = RfxOnSurfaceFaint,
                textAlign = TextAlign.Center,
                overflow = TextOverflow.Ellipsis,
                maxLines = 1,
                modifier = Modifier.padding(8.dp),
            )
        }
    }
}

/**
 * Wide backdrop image (hero/detail). Same Coil-with-fallback behaviour as
 * [PosterImage] but sized by the caller (typically full-width, ~16:9).
 */
@Composable
fun BackdropImage(
    url: String?,
    contentDescription: String?,
    modifier: Modifier = Modifier,
) {
    var failed by remember(url) { mutableStateOf(false) }
    Box(modifier.background(RfxSurfaceElevated)) {
        if (url != null && !failed) {
            AsyncImage(
                model = ImageRequest.Builder(androidx.compose.ui.platform.LocalContext.current)
                    .data(url)
                    .crossfade(true)
                    .build(),
                contentDescription = contentDescription,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
                onState = { state -> failed = state is AsyncImagePainter.State.Error },
            )
        }
    }
}

private fun initials(title: String?): String {
    val clean = title?.trim().orEmpty()
    if (clean.isEmpty()) return "?"
    return clean.split(Regex("\\s+"))
        .take(2)
        .mapNotNull { it.firstOrNull()?.uppercaseChar() }
        .joinToString("")
        .ifEmpty { "?" }
}
