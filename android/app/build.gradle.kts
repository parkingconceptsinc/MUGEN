import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val sharedRelease = JsonSlurper().parse(rootProject.file("../shared/release.json")) as Map<*, *>

android {
    namespace = "com.parkingconcepts.mortimer"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.parkingconcepts.mortimer"
        minSdk = 26
        targetSdk = 35
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        manifestPlaceholders["appLabel"] = "MUGEN"
        // Both apps use the same checked-in release; overrides are for explicit builds.
        versionCode = providers.gradleProperty("androidVersionCode").orElse(sharedRelease["androidVersionCode"].toString()).get().toInt()
        versionName = providers.gradleProperty("androidVersionName").orElse(sharedRelease["version"].toString()).get()
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions { jvmTarget = "17" }


    signingConfigs {
        create("release") {
            storeFile = file(System.getenv("ANDROID_KEYSTORE_PATH") ?: "missing-release.keystore")
            storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: ""
            keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: ""
            keyPassword = System.getenv("ANDROID_KEY_PASSWORD") ?: ""
        }
    }

    buildTypes {
        getByName("debug") {
            if (providers.gradleProperty("devicePreview").orNull == "true") {
                applicationIdSuffix = ".preview"
                versionNameSuffix = "-preview"
                manifestPlaceholders["appLabel"] = "MUGEN Preview"
            }
        }
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
    testOptions {
        unitTests.isIncludeAndroidResources = true
        unitTests.all {
            // Use Maven Central's canonical endpoint for Robolectric SDK jars.
            // The default repo1 endpoint returned HTTP 429 on fresh CI runners.
            it.systemProperty("robolectric.dependency.repo.url", "https://repo.maven.apache.org/maven2")
        }
    }
    sourceSets.getByName("test").resources.srcDir("../../shared/fixtures")
    sourceSets.getByName("main").assets.srcDir("../../shared/tv")
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation(platform("androidx.compose:compose-bom:2025.01.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.media:media:1.7.0")
    implementation("androidx.media3:media3-exoplayer:1.6.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.6.1")
    // Official VideoLAN LibVLC engine for native Android video and difficult codecs.
    implementation("org.videolan.android:libvlc-all:3.6.1")
    implementation("androidx.media3:media3-ui:1.6.1")
    implementation("androidx.media3:media3-session:1.6.1")
    implementation("androidx.media3:media3-transformer:1.6.1")
    implementation("androidx.media3:media3-effect:1.6.1")
    // CBR/CB7 comics (RAR4, RAR5, 7z) through libarchive, from Maven Central.
    implementation("me.zhanghai.android.libarchive:library:1.1.6")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
}
