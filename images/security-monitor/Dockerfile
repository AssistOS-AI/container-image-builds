FROM docker.io/assistos/ploinky-node@sha256:accd925fcbf460c1f4c7a5cd9e2d46539c615bbfad2e896cabb7556d8050a669 AS build
# Runtime image of the Security Monitor agent: the pinned Ploinky Node base plus the YARA-X scanner and a pinned YARA
# Forge rule package, compiled during this build. Nothing is downloaded when the image runs, and no application source
# is copied in. Every download is verified against the SHA-256 pinned here and in sources.lock.json (a test keeps the
# two equal). This stage fetches, verifies, compiles and indexes; the final stage copies only the finished files.
ARG TARGETARCH
USER root
WORKDIR /tmp/security-monitor-build
COPY rule-index.mjs secmon-test-marker.yar ./
RUN set -eux; \
    case "$TARGETARCH" in \
      amd64) yara_arch=x86_64;  yara_sha=d41f47bf8f22fd68c70ca4d72c1d26276a81b247b23afb48acc19944ac2a3cd8; \
             yara_binary_sha=5f50312c9f838956eff6c394fdcc6b684c9f4c50718e8086baccbb79871644f3 ;; \
      arm64) yara_arch=aarch64; yara_sha=06d73202cfccaa842c883083988812fe1e484241f563f41a2c0bfcd2d33a51c4; \
             yara_binary_sha=969a806cc298bd5b3cb0e6abda47eac0e716d8dd3915b8938bdc1305d318bd16 ;; \
      *) echo "unsupported TARGETARCH=$TARGETARCH" >&2; exit 1 ;; \
    esac; \
    yara_asset="yara-x-v1.25.0-${yara_arch}-unknown-linux-gnu.tar.gz"; \
    forge_sha=edcf7089d95c724bd878dd67f8465989ef081757ccf521e7138db6ec0fabd871; \
    forge_member_sha=9ad9e038336ca5170d56eff1afc217fb7bd0d9a78954983161a20a9add41e3cf; \
    yara_license_sha=fdf05444c9178e662fa28810d94a1fa6ec32d7be798241c98094213317265880; \
    fetch() { curl --fail --location --silent --show-error --proto '=https' --tlsv1.2 "$1" -o "$2"; }; \
    fetch "https://github.com/VirusTotal/yara-x/releases/download/v1.25.0/$yara_asset" "$yara_asset"; \
    fetch https://github.com/YARAHQ/yara-forge/releases/download/20261206/yara-forge-rules-core.zip yara-forge-rules-core.zip; \
    fetch https://raw.githubusercontent.com/VirusTotal/yara-x/v1.25.0/LICENSE yara-x-LICENSE.txt; \
    printf '%s  %s\n' "$yara_sha" "$yara_asset" "$forge_sha" yara-forge-rules-core.zip "$yara_license_sha" yara-x-LICENSE.txt \
      | sha256sum --check --strict -; \
    # The scanner: the archive holds exactly one member, the yr binary.
    test "$(tar -tzf "$yara_asset")" = yr; \
    tar -xzf "$yara_asset" yr; \
    printf '%s  %s\n' "$yara_binary_sha" yr | sha256sum --check --strict -; \
    # The rule package: the archive holds exactly the core rule file, read as bytes and never executed.
    python3 -I -c 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); n = z.namelist(); \
assert n == ["packages/core/", "packages/core/yara-rules-core.yar"], n; \
open(sys.argv[2], "wb").write(z.read(n[1]))' yara-forge-rules-core.zip yara-rules-core.yar; \
    printf '%s  %s\n' "$forge_member_sha" yara-rules-core.yar | sha256sum --check --strict -; \
    mkdir -p /stage/bin /stage/security-monitor/licenses; \
    install -m 0555 -o root -g root yr /stage/bin/yr; \
    # The owner's decision: the package without the rules that state no licence and without the GPL rules. The filter works
    # per rule, writes the rule source that is compiled (never shipped) and the index, and fails the build unless the
    # package, kept and dropped counts are exactly these.
    EXPECT_PACKAGE_RULES=5074 EXPECT_KEPT_RULES=4529 EXPECT_DROPPED_NO_LICENCE=417 EXPECT_DROPPED_GPL=128 FORGE_TAG=20261206 \
      node rule-index.mjs index yara-rules-core.yar secmon-test-marker.yar /stage/security-monitor filtered-rules.yar; \
    # One compile of the filtered package: a rule that does not compile under YARA-X is an error that fails the build.
    # No flag may skip rules (--ignore-invalid-rules, --ignore-module) or relax the syntax. Warnings are not errors;
    # their kinds are counted here and the full text is kept out of the log.
    /stage/bin/yr compile --output /stage/security-monitor/rules.yarc \
      forge_core:filtered-rules.yar secmon_test:secmon-test-marker.yar 2> compile-stderr.txt \
      || { cat compile-stderr.txt >&2; echo "yr compile failed" >&2; exit 1; }; \
    echo "yr compile warnings by kind:"; \
    grep -o '^warning\[[a-z_]*\]' compile-stderr.txt | sort | uniq -c | sort -rn; \
    cp yara-x-LICENSE.txt /stage/security-monitor/licenses/yara-x-BSD-3-Clause.txt; \
    BASE_IMAGE=docker.io/assistos/ploinky-node@sha256:accd925fcbf460c1f4c7a5cd9e2d46539c615bbfad2e896cabb7556d8050a669 \
    FORGE_MEMBER_SHA256="$forge_member_sha" \
    YARA_X_VERSION=1.25.0 YARA_X_ASSET="$yara_asset" YARA_X_ASSET_SHA256="$yara_sha" YARA_X_BINARY_SHA256="$yara_binary_sha" \
    YARA_X_LICENSE_SHA256="$yara_license_sha" FORGE_TAG=20261206 FORGE_ASSET=yara-forge-rules-core.zip FORGE_ASSET_SHA256="$forge_sha" \
    COMPILED_RULES_SHA256="$(sha256sum /stage/security-monitor/rules.yarc | cut -d ' ' -f1)" \
    RULE_INDEX_SHA256="$(sha256sum /stage/security-monitor/rule-index.json | cut -d ' ' -f1)" \
    RULE_COUNT="$(node -p 'JSON.parse(require("fs").readFileSync("/stage/security-monitor/rule-index.json")).ruleCount')" \
      node rule-index.mjs version /stage/security-monitor/version.json /stage/security-monitor/rule-index.json; \
    # The marker rule must match the fixed string and nothing else, and the compiled rules must agree with the index.
    printf 'prefix SECMON_TEST_MARKER_5b1c0e7a9d2f4f3a8c612e4b7a9d0c13 suffix\n' > marker-file.txt; \
    printf 'no marker here\n' > plain-file.txt; : > empty-file.txt; \
    /stage/bin/yr scan -C -o ndjson -e /stage/security-monitor/rules.yarc marker-file.txt | grep -q '"identifier":"secmon_test_marker"'; \
    test -z "$(/stage/bin/yr scan -C -o ndjson -e /stage/security-monitor/rules.yarc plain-file.txt)"; \
    /stage/bin/yr scan -C -n -o ndjson -e /stage/security-monitor/rules.yarc empty-file.txt > unmatched.ndjson; \
    node rule-index.mjs check /stage/security-monitor/rule-index.json unmatched.ndjson /stage/security-monitor/rules.yarc filtered-rules.yar.dropped-names.txt; \
    find /stage -type d -exec chmod 0555 {} +; \
    find /stage/security-monitor -type f -exec chmod 0444 {} +; \
    chown -R root:root /stage

FROM docker.io/assistos/ploinky-node@sha256:accd925fcbf460c1f4c7a5cd9e2d46539c615bbfad2e896cabb7556d8050a669
USER root
# Everything the monitor relies on is root-owned and not writable. The build stage set the owners and file modes, which
# COPY keeps, so only the directories (COPY and WORKDIR create them as 0755) change mode here and no file layer is rewritten.
COPY --from=build /stage/bin/yr /usr/local/bin/yr
COPY --from=build /stage/security-monitor /opt/security-monitor
WORKDIR /opt/security-monitor-runtime
COPY --chown=0:0 --chmod=0444 sources.lock.json smoke-runtime.mjs rule-index.mjs ./
RUN set -eux; \
    chmod 0555 /opt/security-monitor /opt/security-monitor/licenses /opt/security-monitor-runtime; \
    test "$(stat -c '%u:%g %a' /usr/local/bin/yr)" = '0:0 555'; \
    test "$(stat -c '%u:%g %a' /opt/security-monitor)" = '0:0 555'; \
    test "$(stat -c '%u:%g %a' /opt/security-monitor/licenses)" = '0:0 555'; \
    test "$(stat -c '%u:%g %a' /opt/security-monitor/rules.yarc)" = '0:0 444'; \
    test "$(stat -c '%u:%g %a' /opt/security-monitor-runtime/smoke-runtime.mjs)" = '0:0 444'
USER 1000:1000
