fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    // intel_tex_2's prebuilt objects are C++; Linux linkers do not add its runtime on their own.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux") {
        println!("cargo:rustc-link-lib=stdc++");
    }
}
