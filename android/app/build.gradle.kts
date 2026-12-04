plugins {
    id("com.android.application")
}

val releaseKeystore = providers.environmentVariable("ANDROID_KEYSTORE_PATH").orNull
val appVersion = providers.environmentVariable("ANDROID_VERSION_NAME").orNull ?: "0.0.0"
val (major, minor, patch) =
    requireNotNull(Regex("""(\d{1,3})\.(\d{1,2})\.(\d{1,2})""").matchEntire(appVersion)) {
        "ANDROID_VERSION_NAME must be MAJOR.MINOR.PATCH with MINOR and PATCH below 100, got $appVersion"
    }.destructured

android {
    buildFeatures {
        buildConfig = true
    }

    namespace = "online.nbtesportsclub.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "online.nbtesportsclub.app"
        minSdk = 26
        targetSdk = 36
        versionCode = maxOf(1, major.toInt() * 10_000 + minor.toInt() * 100 + patch.toInt())
        versionName = appVersion
    }

    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = file(releaseKeystore)
                storePassword = providers.environmentVariable("ANDROID_KEYSTORE_PASSWORD").get()
                keyAlias = providers.environmentVariable("ANDROID_KEY_ALIAS").get()
                keyPassword = providers.environmentVariable("ANDROID_KEY_PASSWORD").get()
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release")
        }
    }

    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
}

dependencies {
    implementation("androidx.activity:activity:1.13.0")
    implementation("androidx.webkit:webkit:1.18.0")
}
