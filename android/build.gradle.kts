// Top-level build file. Plugins are declared here (without applying them) so the
// version catalog fixes their versions in one place; the :app module applies them.
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.serialization) apply false
}
