plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "nl.quizavond.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "nl.quizavond.tv"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.1"
        // Where the game is hosted. Override for testing: ./gradlew assembleRelease -PgameUrl=http://192.168.2.10:8765
        val gameUrl = (project.findProperty("gameUrl") as String?) ?: "https://quizavond.sep.dev"
        buildConfigField("String", "GAME_URL", "\"$gameUrl\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Signed with the debug key so the release APK can be sideloaded straight away.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

