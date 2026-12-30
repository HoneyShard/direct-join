use std::path::Path;
use std::process::Command;

fn main() {
    build_pointer_shim();
    tauri_build::build()
}

/// Compiles the library converted iOS clients load. They only run on Apple
/// Silicon, so it is always arm64 no matter what the manager is built for.
fn build_pointer_shim() {
    const SOURCES: [&str; 5] =
        ["shim/pointer.m", "shim/pointerlock.m", "shim/buttons.m", "shim/scale.m", "shim/memory.c"];
    for source in SOURCES {
        println!("cargo:rerun-if-changed={source}");
    }

    let sdk = Command::new("xcrun")
        .args(["--sdk", "macosx", "--show-sdk-path"])
        .output()
        .expect("failed to run xcrun");
    assert!(sdk.status.success(), "the macOS SDK was not found");
    let sdk = String::from_utf8(sdk.stdout).unwrap();
    let sdk = sdk.trim();
    let out = Path::new(&std::env::var("OUT_DIR").unwrap()).join("libRaptorPointer.dylib");

    let status = Command::new("xcrun")
        .args(["--sdk", "macosx", "clang", "-dynamiclib", "-fobjc-arc", "-Os"])
        .args(["-Wall", "-target", "arm64-apple-ios14.0-macabi", "-isysroot", sdk])
        .arg("-iframework")
        .arg(format!("{sdk}/System/iOSSupport/System/Library/Frameworks"))
        .args(["-framework", "UIKit", "-framework", "Foundation", "-framework", "CoreGraphics"])
        .args(["-install_name", "@executable_path/Frameworks/libRaptorPointer.dylib"])
        .args(SOURCES)
        .arg("-o")
        .arg(&out)
        // Cargo sets this for the manager itself, it conflicts with the target
        .env_remove("MACOSX_DEPLOYMENT_TARGET")
        .status()
        .expect("failed to run clang");
    assert!(status.success(), "failed to compile the iOS client shim");
}
