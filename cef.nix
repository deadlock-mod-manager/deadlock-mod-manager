{
  cef-binary,
  lib,
  runCommand,
  stdenv,
}:

let
  # Match cef-dll-sys in Cargo.lock. Its build script expects the headers,
  # binaries and resources under one CEF_PATH with the original archive name.
  cef = (cef-binary.override {
    version = "156.0.30";
    gitRevision = "6028375";
    chromiumVersion = "156.0.8078.96";
    srcHashes = {
      x86_64-linux = "sha256-NW25nWU2mKqbp4sillAytPpbI7oHn/26pdKKhTDwQBE=";
      aarch64-linux = "sha256-5tPdVPB8keuN9guBFLEWyf9DcMi/W2cuj7fXsnR7kVM=";
    };
  }).overrideAttrs (prev: {
    # The pinned nixpkgs still patches two ANGLE libraries removed in CEF 156.
    installPhase = lib.concatStringsSep "\n" (
      builtins.filter
        (line: !lib.hasInfix "libEGL.so" line && !lib.hasInfix "libGLESv2.so" line)
        (lib.splitString "\n" prev.installPhase)
    );
  });
  archive = builtins.toJSON {
    type = "minimal";
    name = builtins.baseNameOf cef.src.url;
    sha1 = {
      x86_64-linux = "0b4c2189e3b93033bbef13add1a86f66849c1e62";
      aarch64-linux = "ea8f06c33514f9f3d75ca003437f9ac45223e07d";
    }.${stdenv.hostPlatform.system};
  };
in
runCommand "cef-${cef.version}" { } ''
  mkdir -p "$out"
  ln -s ${cef}/Release/* ${cef}/Resources/* "$out/"
  ln -s ${cef}/{CMakeLists.txt,cmake,include,libcef_dll} "$out/"
  echo '${archive}' > "$out/archive.json"
''
