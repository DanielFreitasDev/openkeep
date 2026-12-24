plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "dev.openkeep.android"
    compileSdk { version = release(37) { minorApiLevel = 1 } }
    defaultConfig {
        applicationId = "dev.openkeep.android"
        minSdk = 26
        targetSdk = 36
        versionCode = providers.gradleProperty("releaseCode").map(String::toInt).orElse(1).get()
        versionName = providers.gradleProperty("releaseVersion").orElse("0.0.0").get()
        // For resources that have to name the app.
        resValue("string", "package_name", "dev.openkeep.android")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    buildTypes {
        release { buildConfigField("boolean", "MEASURABLE", "false") }
        debug {
            applicationIdSuffix = ".debug"
            resValue("string", "package_name", "dev.openkeep.android.debug")
            buildConfigField("boolean", "MEASURABLE", "true")
        }
        // The code users run, installable over the debug app, with motion that can be slowed down.
        create("benchmark") {
            initWith(getByName("release"))
            applicationIdSuffix = ".debug"
            resValue("string", "package_name", "dev.openkeep.android.debug")
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += "release"
            buildConfigField("boolean", "MEASURABLE", "true")
        }
    }
    buildFeatures {
        compose = true
        buildConfig = true
        resValues = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    jvmToolchain(21)
    compilerOptions.jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
}

dependencies {
    val bom = platform("androidx.compose:compose-bom:2026.12.00")
    implementation(bom)
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.material3:material3")
    // Keep's sheets are Material Components BottomSheetDialogs: same window motion, dim and drag.
    implementation("com.google.android.material:material:1.14.0")
    // The bar over an open picture. Earlier versions leave the status bar out of it on Android 15.
    implementation("androidx.appcompat:appcompat:1.8.0")
    // Keep's board is built on these views. Using them gives the app its scrolling, drags and
    // list animations instead of a copy of them.
    implementation("androidx.fragment:fragment:1.8.9")
    implementation("androidx.recyclerview:recyclerview:1.4.0")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.2.0")
    implementation("androidx.drawerlayout:drawerlayout:1.2.0")
    implementation("androidx.constraintlayout:constraintlayout:2.2.1")
    implementation("androidx.coordinatorlayout:coordinatorlayout:1.3.0")
    implementation("com.google.android.flexbox:flexbox:3.0.0")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.1")
    implementation("androidx.work:work-runtime-ktx:2.10.2")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.exifinterface:exifinterface:1.4.2")
    // It reads, crops and fades in the pictures of Keep's notes. 5.0.10 is built with Kotlin 2.4.
    implementation("com.github.bumptech.glide:glide:5.0.9")
    implementation("org.jsoup:jsoup:1.18.3")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
    androidTestImplementation(bom)
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
