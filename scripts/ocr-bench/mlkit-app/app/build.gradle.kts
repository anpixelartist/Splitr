plugins { id("com.android.application") }
android {
    namespace = "bench.ocr"
    compileSdk = 36
    defaultConfig { applicationId = "bench.ocr"; minSdk = 29; targetSdk = 36; versionCode = 1; versionName = "1" }
}
dependencies {
    // Bundled Latin model: works offline at once, no Play services download
    implementation("com.google.mlkit:text-recognition:16.0.1")
}
