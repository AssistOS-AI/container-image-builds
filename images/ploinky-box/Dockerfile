# quay.io's immutable OCI index for Podman 5.8.2, verified to include native
# linux/amd64 and linux/arm64 manifests. Candidate CI re-proves the full stack.
ARG PODMAN_BASE=quay.io/podman/stable@sha256:663e0dbf407987b7db3f20d3588c283a8228db17b282d2029a482d4d47e36964
ARG NODE_RUNTIME_IMAGE=docker.io/library/node:24-bookworm-slim@sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df
ARG CLOUDFLARED_IMAGE=docker.io/cloudflare/cloudflared:2026.7.1@sha256:188bb03589a32affed3cf4d0590565ffe67b78866e6b5582574afab2b705bafe
ARG PLOINKY_SOURCE_SHA
# The publication workflow freezes both library selections once, before the
# native builds fan out. They enter the image only as build arguments used for
# the generated provenance records, never as image labels. An empty branch means
# the library was selected by an explicit commit.
ARG AGENTLIB_REPOSITORY
ARG AGENTLIB_BRANCH
ARG AGENTLIB_COMMIT
ARG MCP_SDK_REPOSITORY
ARG MCP_SDK_BRANCH
ARG MCP_SDK_COMMIT

FROM $CLOUDFLARED_IMAGE AS cloudflared

FROM $NODE_RUNTIME_IMAGE AS node-runtime

FROM $PODMAN_BASE AS prepared-rootfs-base

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node-runtime /usr/local/lib/node_modules /usr/local/lib/node_modules
COPY --from=cloudflared /usr/local/bin/cloudflared /usr/local/bin/cloudflared
ARG TARGETARCH
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && dnf install -y --setopt=install_weak_deps=False --setopt=tsflags=nodocs \
        bash \
        bind-utils \
        bubblewrap \
        bzip2 \
        ca-certificates \
        coreutils \
        curl \
        diffutils \
        ffmpeg-free \
        file \
        findutils \
        fuse-overlayfs \
        gawk \
        git \
        grep \
        gzip \
        iproute \
        iputils \
        jq \
        less \
        libcap \
        lsof \
        nano \
        net-tools \
        netavark \
        nmap-ncat \
        openssh-clients \
        patch \
        procps-ng \
        python3 \
        rsync \
        sed \
        aardvark-dns \
        passt \
        slirp4netns \
        tar \
        tree \
        unzip \
        util-linux-core \
        util-linux-script \
        vim-minimal \
        wget \
        which \
        xz \
        zip \
    && dnf clean all \
    && for required_command in \
        awk bash bwrap bzip2 curl diff dig ffmpeg file find git grep gzip host jq less \
        lsof nano nc netstat node npm npx nslookup patch ping podman ps python3 \
        rsync script sed setsid ssh ss tar timeout tree unshare unzip vi wget \
        which xargs xz zip; do \
        command -v "$required_command" >/dev/null \
            || { echo "missing required interactive command: $required_command" >&2; exit 1; }; \
    done \
    && rpm --setcaps shadow-utils \
    && case "$TARGETARCH" in \
        amd64) cloudflared_sha256='a76297bc59df96887b94d8cdb2aabe2401fc7b2bf3527b05d9a311b7341d190a' ;; \
        arm64) cloudflared_sha256='254ee7bd4966d32e87c3d223c4b90d2b8f49e0a6a468484a09ea6346b50b2957' ;; \
        *) echo "unsupported cloudflared architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac \
    && printf '%s  %s\n' "$cloudflared_sha256" /usr/local/bin/cloudflared | sha256sum --check --strict - \
    && test -x /usr/local/bin/cloudflared \
    && cloudflared --version | grep -E '^cloudflared version 2026\.7\.1([[:space:]]|$)' \
    && cloudflared tunnel run --help 2>&1 | grep -F -- '--token-file'

# The pinned Podman base currently ships a user containers.conf. The Box
# entrypoint creates that file together with box-transport.json after
# discovering the outer gateway, so the immutable image must not contain
# either half of that runtime-owned pair. The entrypoint likewise renders the
# user storage.conf that splits the durable image cache from the disposable
# graphroot, so no inherited copy may pre-empt it.
#
# /home/podman/.local/share/ploinky-images is the reusable image storage mount
# and is backed by the workspace's .ploinky/box/images host bind. The dependency
# cache at /opt/ploinky/node_modules is likewise backed by
# .ploinky/box/dependencies. /home/podman/.local/share/containers/storage is left
# on the container writable layer so every nested container record, writable
# layer, and inner named volume dies with the outer Box.
#
# The image has no workspace directory: the supervisor binds each selected host
# workspace at its own absolute path and supplies that path as the Box working
# directory and PLOINKY_WORKSPACE_ROOT when it creates the container.
RUN rm -f /home/podman/.config/containers/containers.conf \
        /home/podman/.config/containers/storage.conf \
    && mkdir -p \
        /opt/ploinky/node_modules \
        /run/ploinky \
        /home/podman/.config/containers \
        /home/podman/.local/share/containers/storage \
        /home/podman/.local/share/ploinky-images \
    && chown -R podman:podman \
        /opt/ploinky \
        /run/ploinky \
        /home/podman/.config \
        /home/podman/.local/share/containers \
        /home/podman/.local/share/ploinky-images \
    && chmod 0700 /run/ploinky /home/podman/.config /home/podman/.config/containers \
    && printf 'assistos/ploinky-box\n' > /etc/ploinky-box

# The split ranges deliberately skip the podman user's own UID/GID while
# supplying 65,534 subordinate IDs. Inner root plus IDs through 65,534 then
# fit in the required 65,535-entry rootless mapping.
RUN test "$(awk -F: '$1 == "podman" { total += $3 } END { print total + 0 }' /etc/subuid)" = 65534 \
    && test "$(awk -F: '$1 == "podman" { total += $3 } END { print total + 0 }' /etc/subgid)" = 65534

COPY sources/ploinky/ploinky-box/entrypoint/ploinky-box-entrypoint /usr/local/bin/ploinky-box-entrypoint
RUN chmod 0755 /usr/local/bin/ploinky-box-entrypoint

# Both library sources are selected once by the publication workflow and packaged
# by the image's own preparation tool. Each Git checkout exists only in its
# builder stage; the sealed copy that enters the runtime image contains no
# repository metadata or persisted credentials.
FROM prepared-rootfs-base AS mcp-sdk-builder

ARG MCP_SDK_REPOSITORY
ARG MCP_SDK_BRANCH
ARG MCP_SDK_COMMIT

COPY images/ploinky-box/prepare-libraries.mjs images/ploinky-box/resolve-libraries.mjs images/ploinky-box/smoke-libraries.mjs /tmp/library-tools/
COPY sources/mcp-sdk /tmp/mcp-sdk

RUN mkdir -p /tmp/ploinky-library-build-home \
    && chown -R podman:podman \
        /tmp/mcp-sdk \
        /tmp/library-tools \
        /tmp/ploinky-library-build-home

USER podman
RUN HOME=/tmp/ploinky-library-build-home node /tmp/library-tools/prepare-libraries.mjs prepare mcp-sdk \
        --source /tmp/mcp-sdk \
        --metadata /tmp/mcp-sdk/.ploinky-box-mcp-sdk.json \
        --repository "$MCP_SDK_REPOSITORY" \
        --branch "$MCP_SDK_BRANCH" \
        --commit "$MCP_SDK_COMMIT"

USER root
RUN chown -R 0:0 /tmp/mcp-sdk \
    && find /tmp/mcp-sdk -type d -exec chmod 0555 {} + \
    && find /tmp/mcp-sdk -type f -exec chmod 0444 {} + \
    && test ! -e /tmp/mcp-sdk/.git \
    && ! find /tmp/mcp-sdk -type l -print -quit | grep -q .

# A missing workspace checkout uses this immutable AgentLib. Its source and
# provenance record are outside both /opt/ploinky host mounts, and the
# build-only Git checkout is removed before any bytes enter the runtime image.
FROM prepared-rootfs-base AS agentlib-builder

ARG AGENTLIB_REPOSITORY
ARG AGENTLIB_BRANCH
ARG AGENTLIB_COMMIT

COPY images/ploinky-box/prepare-libraries.mjs images/ploinky-box/resolve-libraries.mjs images/ploinky-box/smoke-libraries.mjs /tmp/library-tools/
COPY sources/achillesAgentLib /opt/ploinky-agentlib

RUN mkdir -p /usr/local/share/ploinky/agentlib /tmp/ploinky-library-build-home \
    && chown -R podman:podman \
        /opt/ploinky-agentlib \
        /usr/local/share/ploinky/agentlib \
        /tmp/library-tools \
        /tmp/ploinky-library-build-home

USER podman
RUN HOME=/tmp/ploinky-library-build-home node /tmp/library-tools/prepare-libraries.mjs prepare achillesAgentLib \
        --source /opt/ploinky-agentlib \
        --metadata /usr/local/share/ploinky/agentlib/runtime-contract.json \
        --repository "$AGENTLIB_REPOSITORY" \
        --branch "$AGENTLIB_BRANCH" \
        --commit "$AGENTLIB_COMMIT"

USER root
RUN chown -R 0:0 /opt/ploinky-agentlib /usr/local/share/ploinky/agentlib \
    && find /opt/ploinky-agentlib /usr/local/share/ploinky/agentlib -type d -exec chmod 0555 {} + \
    && find /opt/ploinky-agentlib /usr/local/share/ploinky/agentlib -type f -exec chmod a-w {} + \
    && test ! -e /opt/ploinky-agentlib/.git

# node-pty is compiled in the exact Fedora/Node runtime it will execute in.
# Compiler state and the npm build workspace remain confined to this stage.
FROM prepared-rootfs-base AS webtty-builder

ARG PLOINKY_SOURCE_SHA
WORKDIR /tmp/webtty-build

COPY sources/ploinky/core-services/webtty/package.json /tmp/webtty-build/package.json
COPY sources/ploinky/core-services/webtty/package-lock.json /tmp/webtty-build/package-lock.json
COPY sources/ploinky/core-services/webtty/native-probe.mjs /usr/local/share/ploinky/webtty/native-probe.mjs

RUN printf '%s\n' "$PLOINKY_SOURCE_SHA" | grep -Eq '^[0-9a-f]{40}$' \
    && dnf install -y --setopt=install_weak_deps=False --setopt=tsflags=nodocs \
        gcc-c++ \
        make \
    && chown -R podman:podman /tmp/webtty-build

USER podman
RUN npm_config_cache=/tmp/webtty-npm-cache npm ci --omit=dev --no-audit --no-fund \
    && rm -rf \
        /tmp/webtty-build/node_modules/nan \
        /tmp/webtty-build/node_modules/node-pty/deps \
        /tmp/webtty-build/node_modules/node-pty/scripts \
        /tmp/webtty-build/node_modules/node-pty/src \
    && find /tmp/webtty-build/node_modules/node-pty/build \
        -mindepth 1 -maxdepth 1 ! -name Release -exec rm -rf {} + \
    && find /tmp/webtty-build/node_modules/node-pty/build/Release \
        -mindepth 1 -maxdepth 1 ! -name pty.node -exec rm -rf {} + \
    && rm -f /tmp/webtty-build/node_modules/node-pty/binding.gyp \
    && node /usr/local/share/ploinky/webtty/native-probe.mjs \
        --build-contract \
        --package-lock /tmp/webtty-build/package-lock.json \
        --source-sha "$PLOINKY_SOURCE_SHA" \
        --module-root /tmp/webtty-build/node_modules \
        > /tmp/webtty-runtime-contract.json \
    && rm -rf /tmp/webtty-npm-cache

USER root
RUN mkdir -p /usr/local/lib/ploinky/webtty /usr/local/share/ploinky/webtty \
    && cp -a /tmp/webtty-build/node_modules /usr/local/lib/ploinky/webtty/node_modules \
    && cp /tmp/webtty-runtime-contract.json \
        /usr/local/share/ploinky/webtty/runtime-contract.json \
    && chown -R 0:0 /usr/local/lib/ploinky/webtty /usr/local/share/ploinky/webtty

USER podman
RUN node /usr/local/share/ploinky/webtty/native-probe.mjs --verify

USER root

# Reconstruct the distributable rootfs from the pristine runtime base. Only the
# immutable production dependency tree and its self-verifying private contract
# cross the compiler boundary.
FROM prepared-rootfs-base AS prepared-rootfs

COPY --from=mcp-sdk-builder /tmp/mcp-sdk /usr/local/lib/ploinky/mcp-sdk
COPY images/ploinky-box/smoke-libraries.mjs /usr/local/share/ploinky/smoke-libraries.mjs
COPY --from=agentlib-builder /opt/ploinky-agentlib /opt/ploinky-agentlib
COPY --from=agentlib-builder /usr/local/share/ploinky/agentlib /usr/local/share/ploinky/agentlib
COPY --from=webtty-builder /usr/local/lib/ploinky/webtty/node_modules /usr/local/lib/ploinky/webtty/node_modules
COPY --from=webtty-builder /usr/local/share/ploinky/webtty/native-probe.mjs /usr/local/share/ploinky/webtty/native-probe.mjs
COPY --from=webtty-builder /usr/local/share/ploinky/webtty/runtime-contract.json /usr/local/share/ploinky/webtty/runtime-contract.json

RUN chown -R 0:0 \
        /usr/local/lib/ploinky/mcp-sdk \
        /usr/local/share/ploinky/smoke-libraries.mjs \
        /usr/local/lib/ploinky/webtty \
        /usr/local/share/ploinky/webtty \
    && find /usr/local/lib/ploinky/mcp-sdk -type d -exec chmod 0555 {} + \
    && find /usr/local/lib/ploinky/mcp-sdk -type f -exec chmod 0444 {} + \
    && chmod 0555 /usr/local/share/ploinky/smoke-libraries.mjs \
    && find /usr/local/lib/ploinky/webtty -type d -exec chmod 0555 {} + \
    && find /usr/local/lib/ploinky/webtty -type f -exec chmod 0444 {} + \
    && chmod 0555 /usr/local/share/ploinky/webtty \
        /usr/local/share/ploinky/webtty/native-probe.mjs \
    && chmod 0444 /usr/local/share/ploinky/webtty/runtime-contract.json \
    && ! command -v cc \
    && ! command -v c++ \
    && ! command -v gcc \
    && ! command -v g++ \
    && ! command -v make \
    && ! find /root /home/podman -xdev -type d \
        \( -name .npm -o -name .cache -o -name node-gyp \) -print -quit | grep -q . \
    && ! find /usr/local/lib/ploinky/webtty -type f \
        \( -name '*.c' -o -name '*.cc' -o -name '*.h' -o -name '*.hpp' \
        -o -name '*.o' -o -name '*.a' -o -name binding.gyp \) \
        -print -quit | grep -q . \
    && test ! -e /tmp/webtty-build \
    && test ! -e /usr/local/lib/ploinky/mcp-sdk/.git \
    && test ! -e /opt/ploinky-agentlib/.git \
    && ! find /opt/ploinky-agentlib /usr/local/share/ploinky/agentlib \
        \( ! -user root -o ! -group root -o \( ! -type l -a -perm /022 \) \) -print -quit | grep -q . \
    && ! find /usr/local/lib/ploinky/mcp-sdk -type l -print -quit | grep -q . \
    && test "$(find /usr/local/lib/ploinky/webtty -type f -name '*.node' | wc -l)" -eq 1

USER podman
WORKDIR /
RUN node /usr/local/share/ploinky/smoke-libraries.mjs smoke \
    && node /usr/local/share/ploinky/smoke-libraries.mjs self-test \
    && node /usr/local/share/ploinky/webtty/native-probe.mjs --verify

USER root
WORKDIR /

FROM scratch AS runtime

COPY --from=prepared-rootfs / /

# Reapply Fedora's shadow-utils file capabilities after the filesystem copy.
# The native publication gates also verify the setuid-root fallback so either
# supported privilege mechanism remains explicit and testable.
RUN rpm --setcaps shadow-utils

ENV PATH=/opt/ploinky/bin:/usr/local/bin:/usr/bin \
    USER=podman \
    HOME=/home/podman \
    PLOINKY_DISABLE_HOST_SANDBOX=1 \
    container=oci \
    _CONTAINERS_USERNS_CONFIGURED="" \
    BUILDAH_ISOLATION=chroot

# A neutral working directory: each created Box receives --workdir and
# PLOINKY_WORKSPACE_ROOT set to its selected host workspace path.
USER podman
WORKDIR /
ENTRYPOINT ["/usr/local/bin/ploinky-box-entrypoint"]
