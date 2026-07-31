plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "com.romeflix.tv"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.romeflix.tv"
        minSdk = 23
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"

        // jlibtorrent ships native .so libraries. Restrict to the two ABIs the
        // contract targets: arm64-v8a (real Android TV boxes / phones) and
        // x86_64 (the emulator). This keeps the APK small and avoids pulling
        // unavailable ABI variants of the jlibtorrent dependency.
        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64")
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            // R8 is disabled by default here so the contract's dependencies
            // (jlibtorrent JNI, BouncyCastle providers) are never stripped by an
            // unreviewed shrink. proguard-rules.pro documents the keep rules to
            // enable when shrinking is turned on.
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        // Generates BuildConfig (AppContainer reads BuildConfig.DEBUG).
        buildConfig = true
    }

    composeOptions {
        // Must match Kotlin 1.9.24 (see libs.versions.toml).
        kotlinCompilerExtensionVersion = "1.5.14"
    }

    packaging {
        resources {
            excludes += listOf(
                "/META-INF/{AL2.0,LGPL2.1}",
                "META-INF/versions/9/OSGI-INF/MANIFEST.MF",
                // BouncyCastle ships a signed jar; drop its signature files so the
                // repackaged APK does not carry conflicting META-INF entries.
                "META-INF/*.SF",
                "META-INF/*.DSA",
                "META-INF/*.RSA"
            )
        }
    }
}

dependencies {
    // --- AndroidX plumbing to host Compose ---
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)

    // --- Compose (BOM-managed) ---
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    debugImplementation(libs.androidx.compose.ui.tooling)

    // --- Compose for TV ---
    implementation(libs.androidx.tv.material)
    implementation(libs.androidx.tv.foundation)

    // --- Navigation ---
    implementation(libs.androidx.navigation.compose)

    // --- DataStore ---
    implementation(libs.androidx.datastore.preferences)

    // --- Media3 / ExoPlayer ---
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.exoplayer.hls)
    implementation(libs.media3.ui)
    implementation(libs.media3.datasource)

    // --- Networking + serialization ---
    implementation(libs.retrofit)
    implementation(libs.retrofit.kotlinx.serialization.converter)
    implementation(libs.okhttp)
    implementation(libs.okhttp.logging.interceptor)
    implementation(libs.kotlinx.serialization.json)

    // --- Images ---
    implementation(libs.coil.compose)

    // --- P2P: native torrent engine, local HTTP bridge, ed25519 verification ---
    implementation(libs.jlibtorrent)
    implementation(libs.jlibtorrent.android.arm64)
    implementation(libs.jlibtorrent.android.arm)
    implementation(libs.jlibtorrent.android.x8664)
    implementation(libs.nanohttpd)
    implementation(libs.bouncycastle.bcprov)
}
