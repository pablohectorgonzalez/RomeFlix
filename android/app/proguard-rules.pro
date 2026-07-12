# ProGuard/R8 rules for RomeFlix.
#
# Shrinking is disabled in build.gradle.kts (isMinifyEnabled = false) so a debug
# APK behaves identically to release. These rules are kept ready so that turning
# minification on later never strips the JNI, crypto or reflection-driven bits.

# ---- kotlinx.serialization ----
# Keep @Serializable classes and their generated serializers.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class **$$serializer { *; }
-keepclasseswithmembers class com.romeflix.tv.core.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.romeflix.tv.core.**$$serializer { *; }
-keepclassmembers class com.romeflix.tv.core.** {
    <fields>;
}

# ---- jlibtorrent (SWIG/JNI) ----
# The native bindings call into these classes reflectively across the JNI
# boundary; do not rename or remove them.
-keep class com.frostwire.jlibtorrent.** { *; }
-keep class org.libtorrent4j.** { *; }
-dontwarn com.frostwire.jlibtorrent.**

# ---- BouncyCastle (ed25519 verification) ----
-keep class org.bouncycastle.** { *; }
-dontwarn org.bouncycastle.**

# ---- NanoHTTPD (local playback bridge) ----
-keep class fi.iki.elonen.** { *; }
-dontwarn fi.iki.elonen.**

# ---- Retrofit / OkHttp ----
-keepattributes Signature, Exceptions
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn retrofit2.**
-keep,allowobfuscation interface retrofit2.Call
-keep interface com.romeflix.tv.data.api.** { *; }
