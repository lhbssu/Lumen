plugins {
    alias(libs.plugins.android.application)
}

android {
    namespace = "de.blinkt.openvpn"
    compileSdk = 37
    ndkVersion = "30.0.14904198"

    buildFeatures {
        aidl = true
        buildConfig = true
    }

    defaultConfig {
        applicationId = "com.lumen.android"
        minSdk = 26
        targetSdk = 37
        versionCode = 3
        versionName = "1.1.0-test"
        buildConfigField("boolean", "openvpn3", "false")
    }

    flavorDimensions += listOf("brand", "ovpnimpl")
    productFlavors {
        create("lumen") {
            dimension = "brand"
        }
        create("ovpn23") {
            dimension = "ovpnimpl"
            buildConfigField("boolean", "openvpn3", "true")
        }
        create("ovpn2") {
            dimension = "ovpnimpl"
            buildConfigField("boolean", "openvpn3", "false")
        }
    }

    sourceSets {
        getByName("main") {
            assets.directories.add("build/ovpnassets")
        }
        getByName("lumen") {
            java.directories.add("src/lumen/java")
            res.directories.add("src/lumen/res")
        }
        getByName("ovpn2") {
            java.directories.add("src/ovpn2/java")
        }
        getByName("ovpn23") {
            java.directories.add("src/ovpn23/java")
        }
    }

    externalNativeBuild {
        cmake {
            path = File("${projectDir}/src/main/cpp/CMakeLists.txt")
        }
    }

    buildTypes {
        getByName("debug") { isDebuggable = true }
        getByName("release") {
            signingConfig = signingConfigs.getByName("debug")
            isMinifyEnabled = false
            isShrinkResources = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        encoding = "UTF-8"
    }
    lint { abortOnError = false }
    packaging {
        jniLibs { useLegacyPackaging = true }
    }
}

dependencies {
    implementation(libs.androidx.annotation)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.security.crypto)
    implementation(libs.kotlin)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.junit)
    testImplementation(libs.mockito.core)
    testImplementation(libs.robolectric)
    testImplementation(libs.json)
}

