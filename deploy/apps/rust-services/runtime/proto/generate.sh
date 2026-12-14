#!/bin/sh
# Regenerate ../src/pb/internal.rs from internal.proto in a throwaway container on a Docker host.
# protoc and the generator live only in that container; the service build needs neither.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$here/../src/pb"
docker run --rm --no-healthcheck -v "$here:/proto:ro" -v "$here/../src/pb:/out" \
  rust:1.90.0-bookworm@sha256:3914072ca0c3b8aad871db9169a651ccfce30cf58303e5d6f2db16d1d8a7e58f sh -euc '
apt-get update -qq && apt-get install -y -qq protobuf-compiler >/dev/null
mkdir -p /gen/src && cd /gen
cat > Cargo.toml <<EOF
[package]
name = "gen"
version = "0.0.0"
edition = "2024"
[dependencies]
tonic-prost-build = "=0.14.9"
prost-build = "=0.14.6"
EOF
cat > src/main.rs <<EOF
fn main() {
    tonic_prost_build::configure()
        .out_dir("/out")
        .compile_protos(&["/proto/internal.proto"], &["/proto"])
        .unwrap();
}
EOF
cargo run -q
mv /out/chakkritton.internal.v1.rs /out/internal.rs
'
