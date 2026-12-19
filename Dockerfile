# Build Taskwarrior v3.4.2 from source (requires Rust + CMake >= 3.24)
FROM oven/bun:1.3.14-debian AS taskwarrior-builder

ARG TASKWARRIOR_VERSION=3.4.2

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    ca-certificates \
    cmake \
    curl \
    git \
    pkg-config \
    uuid-dev \
    && rm -rf /var/lib/apt/lists/*

# Install Rust toolchain (Taskwarrior requires Rust 1.64+)
RUN curl https://sh.rustup.rs -sSf | sh -s -- -y --profile minimal
ENV PATH="/root/.cargo/bin:${PATH}"

RUN git clone --branch "v${TASKWARRIOR_VERSION}" --depth 1 --recurse-submodules \
      https://github.com/GothenburgBitFactory/taskwarrior.git /tmp/taskwarrior \
    && cmake -S /tmp/taskwarrior -B /tmp/taskwarrior/build -DCMAKE_BUILD_TYPE=Release \
    && cmake --build /tmp/taskwarrior/build -j "$(nproc)" \
    && DESTDIR=/tmp/taskwarrior-install cmake --install /tmp/taskwarrior/build \
    && rm -rf /tmp/taskwarrior

# Final image: Bun runtime with Taskwarrior
FROM oven/bun:1.3.14-debian

# Taskwarrior runtime dependencies (python3 runs the bundled hooks)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libuuid1 \
    python3 \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

COPY --from=taskwarrior-builder /tmp/taskwarrior-install/ /

# Create working directory
WORKDIR /app

# Copy package files first for better caching
COPY package.json bun.lock ./

# Create public directory for postinstall script
RUN mkdir -p public

# Install locked Bun dependencies.
RUN bun install --frozen-lockfile --production

# Copy application files
COPY backend ./backend
COPY public ./public

# Taskwarrior hooks, linked into the hooks folder by the entrypoint.
COPY hooks /opt/taskwarrior-web/hooks
RUN chmod +x /opt/taskwarrior-web/hooks/*

# Expose port
EXPOSE 3000

# Set environment variable for port
ENV PORT=3000

# Ensure Taskwarrior and Bun share a consistent timezone.
# Override at runtime with `-e TZ=Europe/Berlin` (or similar).
ENV TZ=Etc/UTC

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["bun", "run", "start"]
