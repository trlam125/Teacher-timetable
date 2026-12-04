import java.security.MessageDigest
import java.util.Properties

plugins {
    id("com.android.application")
    id("com.chaquo.python")
}

val transferBaseUrl = sequenceOf(providers.gradleProperty("APP_BASE_URL").orNull,
    System.getenv("APP_BASE_URL"))
    .mapNotNull { it?.trim()?.trimEnd('/')?.takeIf(String::isNotEmpty) }
    .firstOrNull() ?: "https://teacher-timetable-lam.onrender.com"
require(transferBaseUrl.isEmpty() || transferBaseUrl.startsWith("https://")) {
    "APP_BASE_URL must use HTTPS when configured"
}
fun quoted(value: String) = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

android {
    namespace = "vn.smarttkb.offline"
    compileSdk = 35
    buildToolsVersion = "35.0.0"
    defaultConfig {
        applicationId = "vn.smarttkb.offline"
        minSdk = 24
        targetSdk = 35
        versionCode = 2
        versionName = "0.2.0-preview"
        testInstrumentationRunner = "vn.smarttkb.offline.OfflineSmokeInstrumentation"
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
        buildConfigField("String", "TRANSFER_BASE_URL", quoted(transferBaseUrl))
    }
    buildFeatures { buildConfig = true }
    signingConfigs {
        getByName("debug") {
            providers.gradleProperty("OFFLINE_DEBUG_KEYSTORE").orNull?.let { storeFile = file(it) }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildTypes {
        release { isMinifyEnabled = false }
    }
}

val portablePython = layout.buildDirectory.dir("generated/portable-python")
val verifyNativeSolver by tasks.registering {
    val checksumFile = file("native/checksums.properties")
    val libraries = listOf("arm64-v8a", "x86_64").associateWith {
        file("src/main/jniLibs/$it/libsmarttkb_cpsat.so")
    }
    inputs.files(libraries.values)
    inputs.file(checksumFile)
    doLast {
        require(checksumFile.isFile) { "Missing CP-SAT checksums. See offline/NATIVE.md to build native libraries." }
        val expected = Properties().apply { checksumFile.inputStream().use { load(it) } }
        libraries.forEach { (abi, library) ->
            require(library.isFile) { "Missing CP-SAT library for $abi. See offline/NATIVE.md." }
            val digest = MessageDigest.getInstance("SHA-256")
            library.inputStream().use { input ->
                val buffer = ByteArray(65536)
                while (true) { val count = input.read(buffer); if (count < 0) break; digest.update(buffer, 0, count) }
            }
            val actual = digest.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
            require(actual == expected.getProperty(abi)) { "CP-SAT checksum mismatch for $abi" }
        }
    }
}
tasks.named("preBuild") { dependsOn(verifyNativeSolver) }
val preparePortablePython by tasks.registering(Sync::class) {
    from(rootProject.projectDir.parentFile) {
        include("app/__init__.py", "app/models.py", "app/logic.py", "app/domain_errors.py", "app/excel_export.py", "app/subject_catalog.py")
        include("app/scheduling/**", "app/offline/**")
        include("app/schedule_audit/**", "app/services/upload_limits.py", "app/services/xml_limits.py")
        include("app/services/__init__.py", "app/services/change_impact/__init__.py", "app/services/change_impact/state.py")
        include("app/services/schedule_operations/**", "app/services/schedule_validation.py", "app/services/excel_compat.py")
        include("app/services/entities/__init__.py", "app/services/entities/validation.py")
        include("app/services/entities/curriculum/__init__.py", "app/services/entities/curriculum/capacity.py", "app/services/entities/curriculum/validation.py")
        exclude("**/__pycache__/**", "**/*.pyc")
    }
    into(portablePython)
}

chaquopy {
    defaultConfig {
        version = "3.13"
        providers.gradleProperty("BUILD_PYTHON").orNull?.let { buildPython(it) }
        pip {
            options("--only-binary", ":all:")
            install("SQLAlchemy==2.0.36")
            install("greenlet==3.1.1")
            install("starlette==0.41.3")
            install("openpyxl==3.1.5")
            install("xlrd==2.0.1")
            install("protobuf==5.29.3")
        }
    }
    sourceSets {
        getByName("main") { srcDir(portablePython) }
    }
}
tasks.configureEach {
    if ((name.startsWith("generate") && name.contains("Python"))
        || (name.startsWith("merge") && name.endsWith("PythonSources"))) dependsOn(preparePortablePython)
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}
