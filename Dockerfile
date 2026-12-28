# Linux（Ubuntu 22.04）构建环境：在 macOS 上打 deb / rpm
# 用法：docker build --platform linux/amd64 -t tauri-linux-builder .
#       docker run --rm --platform linux/amd64 -v "$PWD":/app -w /app \
#         tauri-linux-builder bash -lc 'pnpm install --frozen-lockfile && pnpm tauri build --bundles deb,rpm'
# 产物：src-tauri/target/release/bundle/{deb,rpm}/*
FROM ubuntu:22.04

ENV DEBIAN_FRONTEND=noninteractive

# Tauri 2 Linux 依赖 + serialport/hidapi 需要的 libudev
RUN apt-get update && apt-get install -y --no-install-recommends \
    libwebkit2gtk-4.1-dev \
    build-essential \
    curl \
    wget \
    file \
    libxdo-dev \
    libssl-dev \
    libayatana-appindicator3-dev \
    librsvg2-dev \
    patchelf \
    libudev-dev \
    pkg-config \
    xdg-utils \
    ca-certificates \
    git \
    && rm -rf /var/lib/apt/lists/*

# Node + pnpm（前端构建）
RUN curl -fsSL https://deb.nodesource.com/setup_lts.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g pnpm \
    && npm cache clean --force

# Rust stable
ENV RUSTUP_HOME=/usr/local/rustup \
    CARGO_HOME=/usr/local/cargo \
    PATH=/usr/local/cargo/bin:$PATH
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
    | sh -s -- -y --no-modify-path --profile minimal \
    && rustc --version && cargo --version

WORKDIR /app
CMD ["bash"]
