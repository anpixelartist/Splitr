import java.util.Properties

plugins {
    id("com.android.application")
}

// The site this app opens. Not committed: each deployment has its own
// address (see splitr.properties.example). SPLITR_HOST overrides it, for CI.
val siteProps = Properties().apply {
    rootProject.file("splitr.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}
val host: String = (System.getenv("SPLITR_HOST") ?: siteProps.getProperty("host") ?: "")
    .removePrefix("https://").trimEnd('/')
if (host.isEmpty() && gradle.startParameter.taskNames.any { it.contains("assemble") || it.contains("bundle") }) {
    throw GradleException("Set host in android/splitr.properties (see splitr.properties.example)")
}

val keyProps = Properties().apply {
    rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}

android {
    namespace = "money.splitr.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "money.splitr.app"
        // Android 10: saving the QR to Photos needs no storage permission from here on
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        manifestPlaceholders["hostName"] = host
        manifestPlaceholders["defaultUrl"] = "https://$host/?source=android-app"
        resValue("string", "host_name", host)
        // The app's half of Digital Asset Links (the site serves the other half)
        resValue(
            "string", "asset_statements",
            "[{ \\\"relation\\\": [\\\"delegate_permission/common.handle_all_urls\\\"], " +
                "\\\"target\\\": { \\\"namespace\\\": \\\"web\\\", \\\"site\\\": \\\"https://$host\\\" } }]",
        )
    }
    signingConfigs {
        if (keyProps.getProperty("storeFile") != null) {
            create("release") {
                storeFile = file(keyProps.getProperty("storeFile"))
                storePassword = keyProps.getProperty("storePassword")
                keyAlias = keyProps.getProperty("keyAlias")
                keyPassword = keyProps.getProperty("keyPassword")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
        }
        // Signed with the release key too when there is one, so the site's
        // assetlinks.json matches and the app opens full screen while testing
        debug {
            // Installs next to the real app instead of replacing it
            applicationIdSuffix = ".debug"
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { resValues = true }
}

dependencies {
    // Opens the site full screen in Chrome (a Trusted Web Activity)
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
    // Draws the payment QR
    implementation("com.google.zxing:core:3.5.4")
    // Reads shared receipts on the phone. The reader comes from Google Play services,
    // shared with other apps, so the app stays small (bundling it adds about 20 MB).
    // Until Play services has it (first run offline), shares go to the site's reader.
    implementation("com.google.android.gms:play-services-mlkit-text-recognition:19.0.1")
}
