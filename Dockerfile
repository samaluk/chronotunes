FROM docker.io/library/debian:trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates clang curl git lld python3
WORKDIR /src/blood
COPY blood/toolchain/mise.lock toolchain/mise.lock
RUN python3 - <<'PY'
import subprocess
import tomllib
from pathlib import Path

tools = tomllib.loads(Path("toolchain/mise.lock").read_text())["tools"]
for name, dest in [("anomalyco/blood", "/compiler"), ("WebAssembly/wasi-sdk", "/wasi")]:
    asset = tools["github:" + name][0]["platforms.linux-x64"]
    subprocess.run(["curl", "-fsSL", "--retry", "3", asset["url"], "-o", "/tool.tar.gz"], check=True)
    digest = asset["checksum"].removeprefix("sha256:")
    subprocess.run(["sha256sum", "-c", "-"], input=f"{digest}  /tool.tar.gz\n", text=True, check=True)
    Path(dest).mkdir()
    subprocess.run(["tar", "xzf", "/tool.tar.gz", "--strip-components=1" if dest == "/wasi" else "--strip-components=0", "-C", dest], check=True)
PY
ENV PATH="/compiler:${PATH}" BLOOD_JOBS=2
COPY blood/ ./
RUN python3 -B tests/source.py && blood pkg fetch && mkdir build && \
    BLOOD_CC=/wasi/bin/clang BLOOD_WASM_LD=/wasi/bin/wasm-ld \
    blood build preferences.root --frozen --dev --opt z --lto off --emit cdylib \
    --target wasm32-unknown-unknown -o build/preferences.wasm && \
    blood build party.main --frozen --release --opt s --lto off -o build/chronotunes && \
    strip build/chronotunes && mkdir -p /runtime/app && \
    cp -r build messages web /runtime/app/ && \
    cp --parents /etc/ssl/certs/ca-certificates.crt \
      $(ldd build/chronotunes | awk '/=> \// {print $3} /^[[:space:]]*\// {print $1}') /runtime/

FROM scratch
COPY --from=build /runtime/ /
WORKDIR /app
USER 65532:65532
ENV BIND=0.0.0.0 PORT=8080
EXPOSE 8080
ENTRYPOINT ["/app/build/chronotunes"]
CMD ["serve"]
