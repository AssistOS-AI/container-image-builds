# container-image-builds

Central Docker Hub image build definitions for the Ploinky/AssistOS workspace.
This repository owns the Dockerfiles and GitHub Actions workflows that publish
shared runtime images to the `assistos` Docker Hub organization.

## Images

| Image | Source repo | Build context | Dockerfile | Workflow |
| --- | --- | --- | --- | --- |
| `assistos/ploinky-node:24-trixie-tools` | this repo | `images/ploinky-node` | `images/ploinky-node/Dockerfile` | `publish-ploinky-node-image.yml` |
| `assistos/bizanso-agent:runtime` | this repo, public dependencies and a pinned embedding model; no private application source | `images/bizanso-agent` | `images/bizanso-agent/Dockerfile` | `publish-bizanso-agent-image.yml` |
| `assistos/deep-proof-agent:latest` and `:runtime` (moved together, only on explicit promotion) | this repo, public Debian packages; no private application source | `images/deep-proof-agent` | `images/deep-proof-agent/Dockerfile` | `publish-deep-proof-agent-image.yml` |
| `assistos/security-firewall-agent:runtime` and `:latest` | `AssistOS-AI/AssistOSExplorer` | `securityFirewallAgent` | `images/security-firewall-agent/Dockerfile` | `publish-security-firewall-agent-image.yml` |
| `assistos/security-monitor` (a candidate index per run, addressed by digest) | this repo, public GitHub release assets (YARA-X and a YARA Forge rule package); no private application source | `images/security-monitor` | `images/security-monitor/Dockerfile` | `publish-security-monitor-image.yml` |
| `assistos/onlyoffice-agent:9.3.1` | this repo | `images/onlyoffice-agent` | `images/onlyoffice-agent/Dockerfile` | `publish-onlyoffice-agent-image.yml` |
| `assistos/llm-runtime-cpu:cpu-arm64-smoke` | this repo | `images/llm-runtime-cpu` | `images/llm-runtime-cpu/Dockerfile` | `publish-llm-runtime-cpu-image.yml` |
| `assistos/umami-agent:umami-stack` | this repo | `images/umami-agent` | `images/umami-agent/Dockerfile` | `publish-umami-agent-image.yml` |
| `assistos/local-llm:latest` (multi-arch: reused parent + Vulkan layer on amd64 and arm64; `latest` moves to a proven candidate index only when dispatched with `promote_latest`) | this repo | `images/local-llm` | `images/local-llm/Dockerfile.vulkan`; unchanged parent definitions in `Dockerfile` and `Dockerfile.arm64` | `publish-local-llm-image.yml` |
| `assistos/search-agent:searxng-browser` | `AssistOS-AI/legacy-agents` | `searchAgent` | `images/search-agent/Dockerfile` | `publish-search-agent-image.yml` |
| `assistos/opencode-free-agent` (digest-pinned candidates) | `AssistOS-AI/legacy-agents` | `opencode-free` | `images/opencode-free-agent/Dockerfile` | `publish-opencode-free-agent-image.yml` |
| `assistos/roboteam-agent:runtime` | this repo | `images/roboteam-agent` | `images/roboteam-agent/Dockerfile` | `publish-roboteam-agent-image.yml` |
| `assistos/roboteam-desktop:runtime` | this repo | `images/roboteam-agent` | `images/roboteam-agent/Dockerfile.workstation` | `publish-roboteam-agent-image.yml` |
| `assistos/roboteam-browser:runtime` | this repo | `images/roboteam-agent` | `images/roboteam-agent/Dockerfile.browser` | `publish-roboteam-agent-image.yml` |
| `assistos/robo-work-worker:r10-<commit>` | this repo | `images/robo-work-worker` | `images/robo-work-worker/Dockerfile` | `publish-robo-work-worker-image.yml` |
| `assistos/scriptahub-agent:runtime` (hosted processing runtime) | `Axiologic/ScriptaHubAgent` | repository root of that checkout | `images/scriptahub-agent/Dockerfile` | `publish-scriptahub-agent-image.yml` |
| `assistos/scriptahub-assets:runtime` (`FROM scratch`, multi-arch: only SHA-256-checked model and native files) | `Axiologic/ScriptaHubAgent` | repository root of that checkout | `images/scriptahub-assets/Dockerfile` | `publish-scriptahub-assets-image.yml` |
| `assistos/bwrap-runner:node24-python-trixie` | `AssistOS-AI/basic` | `bwrap-runner` | `images/bwrap-runner/Dockerfile` | `publish-bwrap-runner.yml` |
| `assistos/livekit-server-agent:webmeet-infra` | `AssistOS-AI/webmeet` | `liveKitServerAgent` | `images/livekit-server-agent/Dockerfile` | `publish-livekit-server-agent.yml` |
| `assistos/soul-gateway:node24-sqlite` | `AssistOS-AI/AssistOSExplorer` | `soul-gateway` | `images/soul-gateway/Dockerfile` | `publish-soul-gateway-image.yml` |
| `assistos/ploinky-box:latest` (`runtime` compatibility alias) | this repo, an immutable `AssistOS-AI/ploinky` commit, and the `AssistOS-AI/AchillesAgentLib` and `AssistOS-AI/MCPSDK` commits frozen once per publication | repo root; rootless nested-Podman appliance with the canonical Ploinky entrypoint, bundled AchillesAgentLib and MCP SDK, and integrated cloudflared | `images/ploinky-box/Dockerfile` | `publish-ploinky-box-image.yml` (build, candidate, optional promotion of its own build); `promote-ploinky-box-candidate.yml` (promotion of an already built and accepted candidate) |

The former `assistos/default-local-llm` image is retired and no longer built
here; already published tags are not deleted from the registry. The optional
`llm-runtime-cpu` image remains available.

The `bwrap-runner` workflow checks out exact full-SHA `basic`, `copilot-agents`,
and `legacy-agents` inputs under `sources/`; the latter two supply the Open
Interpreter and GPTResearcher consumer gates. GPTResearcher now comes from `legacy-agents`; the dispatch input and provenance annotation keep their historical `achilles_cli` names for evidence compatibility. Those two SHAs are explicitly
prepublication consumer-code inputs: they contain the ABI/disposition adapters
while retaining the existing privileged declarations and mutable image
references. The workflow neither requires nor creates the later digest-pin and
privilege-removal commits, so publication remains the input to those consumer
changes rather than depending on them. The `livekit-server-agent`
workflow also checks out its source repository under `sources/`. The
`ploinky-box` workflow checks out Ploinky at an exact commit. Its prerequisite
job freezes the AchillesAgentLib and MCP SDK selections once (see
[Ploinky box publication](#ploinky-box-publication)), and each native build
checks out exactly those commits without persisted credentials. The image
consumes the canonical Box entrypoint and the exact WebTTY native package,
lockfile, and self-contained probe from Ploinky; it packages both libraries with
its own tools. Router and application source remain on the read-only runtime
mount. Native architecture images are published by immutable digest.

The LiveKit workflow accepts only the exact 40-character commit SHA at the
current tip of `webmeet/main`, its default branch. The checkout lives at
`sources/webmeet`; both native builds use its `liveKitServerAgent`
directory with this repository's centralized Dockerfile. A single `source` job
checks the source tip once, confirms that the `egress_image` input resolves to
an index whose bytes match its digest and that contains exactly `linux/amd64`
and `linux/arm64`, and passes the source commit time to both builds as their
reproducible-build epoch. Publication follows the
[native archive flow](#onlyoffice-livekit-and-egress-native-archive-publication).
Its three base images are pinned by manifest-list digest, and Ubuntu package
resolution is pinned to a dated repository snapshot with exact direct-package
versions. The pinned `libc-bin` package and both build-time and workflow smoke
gates guarantee that the startup script's `getent` dependency is present.

Merge the relocated `liveKitServerAgent` source into `webmeet/main`
and integrate this workflow change before removing the old source from
AssistOSExplorer. Select the resulting current `webmeet/main` SHA when
dispatching a future build. The source move itself does not require publication
or a change to existing consumer image digests.

The LiveKit workflow keeps its stable `webmeet-infra` release tag and the
`webmeet-infra-<12-character source SHA>` tag, and exposes the verified
multiarchitecture index digest as the `publish` job's `digest` output. An
optional `expected_digest` input constrains that digest. The source revision
and repository are recorded as `org.opencontainers.image.*` labels on each
image. The resulting
`docker.io/assistos/...@sha256:...` reference is written to both the log and
GitHub job summary. Publishing and pinning consumer manifests remain separate
authorized operations.

## OnlyOffice, LiveKit, and Egress native archive publication

`publish-onlyoffice-agent-image.yml`, `publish-livekit-server-agent.yml`, and
`publish-livekit-egress-loopback.yml` build each architecture on its own native
runner, `ubuntu-24.04` for amd64 and `ubuntu-24.04-arm` for arm64. None of them
uses QEMU. Each native job:

1. exports one single-platform build twice, with `--provenance=false`,
   `SOURCE_DATE_EPOCH`, and `rewrite-timestamp=true`: as an OCI layout
   directory and into the runner's daemon;
2. records the layout's manifest, config, layers, diff IDs, and runtime
   configuration with `scripts/oci-layout-index.mjs describe`, which also
   verifies every blob and that every stored layer expands to its declared diff
   ID, so the compressed bytes that are published hold the tested filesystem;
3. requires the loaded image's architecture, root filesystem diff IDs, and
   `Entrypoint`, `Cmd`, `Env`, `User`, `WorkingDir`, and `Labels` to equal the
   layout's (`verify-loaded`);
4. runs the image's native gates against that loaded image with
   `--pull=never`; and
5. uploads the layout and its evidence as an artifact that a re-run of the
   job replaces. Native jobs hold no registry credentials and push nothing.

The image-specific native gates are:

| Workflow | Native gates on each architecture |
| --- | --- |
| OnlyOffice | Tool versions, contract mode and interposer hash, the interposer moving only port 8000 from `0.0.0.0` to `127.0.0.1` and failing closed with status 126 outside its scope, and Document Server reporting `true` on `/healthcheck`. |
| LiveKit | Required and retired commands, the Egress contract hash, and executing `livekit-server`, `egress`, `redis-server`, and `node`. |
| Egress | Contract mode, source commit and binary hash, `egress --version`, the health and template endpoints, the health listener bound only to `127.0.0.1:7981`, and refusal from the bridge network. |

The `publish` job then runs `scripts/oci-layout-index.mjs assemble`. The helper
re-verifies both downloaded layouts, including layer expansion, requires each
member to equal the manifest and diff IDs its native job proved, and writes an
OCI index with exactly the amd64 and arm64 members, serialized byte for byte as
BuildKit writes a multiplatform index without attestations: two-space
indentation, no annotations, and no trailing newline. The same member images
therefore produce the same digest as a Buildx multiplatform build of them;
`tests/fixtures/buildkit-indexes/` holds the published OnlyOffice, LiveKit, and
Egress indexes that the helper reproduces exactly. The job compares
that digest with `expected_digest` (required for OnlyOffice, optional for
LiveKit and Egress) before it logs in. Only then does
`skopeo copy --all --preserve-digests` publish the layout, and the job re-reads
the registry's raw index and requires the same digest and platform set before
it exposes the digest as its output. Evidence from both native jobs, the assembled
index, and the registry copy is retained for 30 days.

Native builds of unchanged image definitions have reproduced the published
member images exactly: the 2026-10-14 OnlyOffice trial rebuilt both
`sha256:0a95ca28…` (amd64) and `sha256:41cf0111…` (arm64), the members of the
approved `sha256:70484bd7…` index. When `expected_digest` does not match, the
failure message and the `assembled.json` evidence report the computed digest
for review.

## Bizanso runtime

The Bizanso runtime contains Node.js, SQLite, document extraction commands, Transformers.js 4.3.1, and the pinned multilingual-e5-small model. Its build context is only `images/bizanso-agent`: it never checks out or copies private Bizanso application source, accounts, workspace data, or credentials. Ploinky mounts the application's private workspace checkout separately at `/app/bizanso`, read-only. The image's dependency adapter and model remain under `/opt/bizanso-runtime`, outside that mount.

`publish-bizanso-agent-image.yml` builds natively on amd64 and arm64, publishes each architecture by digest, and runs its exact image without networking, Linux capabilities, or privilege escalation. The gate checks actual offline multilingual inference, Node SQLite, document commands, UID/GID 1000, and the absence of application source. Assembly verifies both saved proofs against the workflow revision, run, attempt, base image, dependency lock, and model revision. Only those two native manifests enter the run-specific candidate index. `promote_stable=true` explicitly moves `runtime` to the proven index; the default does not move the stable tag.

Publication uses the repository's `DOCKERHUB_TOKEN`, not local Podman credentials or a private-source token. The resulting digest is adopted separately in the private Bizanso repository with `node scripts/adopt-runtime-image.mjs docker.io/assistos/bizanso-agent@sha256:<verified-digest>`. Adoption changes the image reference, read-only source mount, and dependency/model locations; it neither deploys the workspace nor changes identity or user data.

Local verification does not publish or promote:

```bash
node --test tests/bizanso-runtime.test.mjs
podman build -t localhost/bizanso-runtime:check images/bizanso-agent
podman run --rm --network none --cap-drop ALL --security-opt no-new-privileges \
  --entrypoint node localhost/bizanso-runtime:check /opt/bizanso-runtime/smoke-runtime.mjs
```

## Deep Proof runtime

The Deep Proof runtime is the pinned Ploinky Node base plus Bubblewrap, util-linux, poppler-utils, LibreOffice Writer (no GUI), Chromium and the DejaVu and Liberation fonts. Its build context is only `images/deep-proof-agent`: it never checks out or copies the private Deep Proof application source, accounts, workspace data, or credentials, and no private revision is a build input. Ploinky mounts the application's private checkout separately at `/code`. The image's own gate helper and lock stay under `/opt/deep-proof-runtime`, outside that mount.

`publish-deep-proof-agent-image.yml` builds natively on amd64 and arm64, publishes each architecture by digest, and runs its exact image without networking, Linux capabilities, or privilege escalation. The gate checks UID/GID 1000, the Node major version, that `bwrap`, `unshare`, `pdftotext`, `soffice` and `chromium` answer, that the DejaVu font is present, and that nothing exists at `/code`. It never creates a Bubblewrap sandbox; the private checkout's own container tests exercise the locked box. Assembly verifies both saved proofs against the workflow revision, run, attempt, base image, and `sources.lock.json` hash. Only those two native manifests enter the run-specific candidate index. `promote_stable=true`, dispatched from `main` only, records what `latest` and `runtime` pointed to, moves both to the proven index digest with one command, and verifies that each tag resolves to exactly that digest; the default moves no stable tag. The move is not atomic: if it fails part-way, re-run the failed promote job, which writes the same digest again.

Publication uses the repository's `DOCKERHUB_TOKEN`, not local Podman credentials or a private-source token. The Deep Proof manifest adopts the image as `docker.io/assistos/deep-proof-agent:runtime`; adopting a digest instead is a separate change in the private repository.

Local verification does not publish or promote:

```bash
node --test tests/deep-proof-agent-runtime.test.mjs
podman build -t localhost/deep-proof-runtime:check images/deep-proof-agent
podman run --rm --network none --cap-drop ALL --security-opt no-new-privileges \
  --entrypoint node localhost/deep-proof-runtime:check /opt/deep-proof-runtime/smoke-runtime.mjs
```

## Security Firewall image

The [publisher](.github/workflows/publish-security-firewall-agent-image.yml) builds one candidate from this repository's Dockerfile and the selected Explorer commit. Native jobs inspect the exact child digests offline, mounting the dispatcher read-only. They exercise the installed inspector with synthetic PDF and refusal controls; this does not prove deployment-level Bubblewrap isolation, which requires separate guest tests. To publish a candidate, supply the Explorer source commit and leave `promote_runtime` off. For a separate promotion, select this repository’s `main`, enable `promote_runtime` and supply the full Explorer commit containing the approved `.github/qa-firewall.json` receipt. The source and receipt commits may differ only outside the firewall directory.

Promotion reuses both original native proofs and the registry index. It does not rebuild. It saves the previous `latest` and `runtime` selections, including a missing `latest`, before moving either tag. The two tag writes are not atomic. After an interruption inspect the saved before and after results and check for other publishers before retrying the same receipt. Explorer deployment is separate.

## Security Monitor image

The Security Monitor image is the pinned Ploinky Node base (`assistos/ploinky-node@sha256:accd925f...`, the Trixie line that the Deep Proof, Bizanso and other images in this repository already pin) plus the YARA-X command-line scanner and the YARA Forge `core` rule package at tag `20261206`, filtered as the owner decided ("Core without those rules", below). Its build context is only `images/security-monitor`. Nothing is downloaded when the image runs. `sources.lock.json` records every pin and the expected rule counts, and the Dockerfile repeats the digests and counts, which `tests/security-monitor-image.test.mjs` keeps equal.

| Path in the image | Content |
| --- | --- |
| `/usr/local/bin/yr` | YARA-X 1.25.0 (BSD-3-Clause) from the `x86_64` or `aarch64` `unknown-linux-gnu` release archive, checked against the SHA-256 that GitHub reports for each asset and against the binary's own digest. |
| `/opt/security-monitor/rules.yarc` | The filtered `core` package and the test-only rule, compiled by one `yr compile` during the build, in the namespaces `forge_core` and `secmon_test`. A rule that does not compile under YARA-X fails the build: the build uses none of `--ignore-invalid-rules`, `--ignore-module` or `--relaxed-re-syntax`. |
| `/opt/security-monitor/rule-index.json` | Every kept rule (namespace, name, author, licence, the licence the rule states itself, licence URL, source file, source set, tags, whether it is private) so a finding can credit the author of the rule that matched, plus a `filter` record with the counts and the SHA-256 of the sorted list of dropped rule names. The build fails unless the parsed rule count equals the package header and the sum of the per-set counts, unless the kept and dropped counts are exactly the expected ones, and unless the index and the compiled rules name the same reported rules. Dropped rules, and the sets that lost every rule, do not appear in it. |
| `/opt/security-monitor/licenses/` | The licence text of every source set that still has a kept rule (Detection Rule License, BSD 2-Clause, Apache 2.0, MIT), taken from the package's own comments, plus the YARA-X licence (the release archive carries only the binary). No GPL text is shipped, because no GPL rule is. |
| `/opt/security-monitor/version.json` | The YARA-X version, the Forge tag, the base image, every pinned and computed digest, and the rule filter record (policy, owner decision, package, kept and dropped counts, digest of the dropped-name list). |

The test-only rule `secmon_test_marker` (namespace `secmon_test`) matches the fixed string `SECMON_TEST_MARKER_5b1c0e7a9d2f4f3a8c612e4b7a9d0c13`. Every file above is owned by root and not writable; the image ends with `USER 1000:1000`, the `uid:gid` form that Ploinky needs to apply its user mapping.

`publish-security-monitor-image.yml` is dispatched by hand and has no inputs. It builds natively on `ubuntu-24.04` and `ubuntu-24.04-arm`, pushes each architecture by digest, runs `smoke-runtime.mjs` in the exact digest without network, capabilities or privilege escalation, verifies both saved proofs against the workflow revision, run, attempt, base image and lock hash, and assembles a run-specific candidate index of exactly the two proven manifests. It moves no stable tag: the consuming manifest pins the candidate's digest in a separate change. The runtime gate scans files under the system temporary directory, because `/root` is not writable for user 1000 outside Ploinky.

Scanner output for a parser: use `yr scan -C -o ndjson --print-namespace --print-meta --print-tags /opt/security-monitor/rules.yarc <file>`. A file that matches prints one JSON line with `path` and `rules[]` (`identifier`, `namespace`, `meta` as ordered pairs, `tags`); a file that matches nothing prints nothing. The single-object `-o json` form carries no namespace. A missing target prints `error: can't open ...` on stderr and still exits 0 with no match, and a file that is not compiled rules exits 1, so a parser must read stderr and must not treat exit 0 with empty output as proof that a file was scanned.

Core without those rules (owner decision, Daniel, 2026-12-11): the package header counts 5074 rules from 33 source sets, and the image ships 4529 kept rules plus the marker rule. The filter runs in the build stage, before `yr compile`, per rule and not per set. A rule's effective licence is the licence it states itself in its meta (`license` or `malpedia_license`) when that says something, otherwise the licence of its source set. A rule is dropped when its effective licence is absent ("NO LICENSE SET", `N/A` or nothing), or when it is under a GPL licence at set level or rule level. The build compiles the filtered source and fails unless the package, kept and dropped counts are exactly 5074, 4529, 417 and 128, and unless no dropped rule name appears as a whole identifier in the compiled rules. The filtered source, the dropped-name list and the GPL texts are build-stage files and are not in the image.

| Source licence of the rules | Sets | Rules | Treatment |
| --- | --- | --- | --- |
| Detection Rule License 1.1 | 5 (Signature Base, SEKOIA, Dr4k0nia, Cod3nym, Synacktiv) | 1762 kept | Commercial use, modification and redistribution are allowed. Sharing the rules must keep the rule's `author`, a link to the rule set or rule, and the licence text or link; messages based on a match must keep the author, so findings show it (the index has `author` and `source` for every rule). The licence texts ship. |
| BSD 2-Clause | 5 (DitekSHen, FireEye-RT, Volexity, ESET, WithSecureLabs) | 958 kept | Copyright notice, conditions and disclaimer kept in the documentation that accompanies a binary form; the texts ship. |
| Apache 2.0 | 2 (GCTI, Trellix ARC) | 139 kept | Licence text and notices kept; the texts ship. |
| MIT | 2 (Telekom Security, Elceef) | 22 kept | Copyright and permission notice kept; the texts ship. |
| No set licence, but each rule states one in its meta | 3 sets: Malpedia (`malpedia_license = "CC BY-SA 4.0"`, 1621 rules), BlackBerry (`license` names Apache License 2.0 and asks for credit to the originator in derivatives, 20 of 21 rules), CadoSecurity (`license = "Apache License 2.0"`, 7 rules) | 1648 kept | Kept because each rule states a licence; the statement is in the index as `ruleLicense`. CC BY-SA 4.0 requires attribution and sharing adaptations under the same licence. No separate licence text accompanies these statements. |
| NO LICENSE SET in the package comments, and the rule states none | 14 whole sets and 1 BlackBerry rule | 417 dropped | The package grants no redistribution right for them. |
| GPL 3.0 | 2 sets (CAPE, craiu) | 128 dropped | Strong copyleft; the rules and the GPL texts are left out. |

Signature Base's 1048 rules carry the Detection Rule License at set level, but 11 of them state another licence in their own meta (CC BY 4.0, MIT, BSD 2-Clause, or the Volexity licence); they are kept under the licence they state, which `ruleLicense` shows. Before the decision, the package's 17 sets with "NO LICENSE SET" held 2065 rules, of which 1648 state a licence in their own rule meta and 417 state none; a scan of every meta key, not only `license_url`, found those statements.

The amd64 proof (A37) is not part of the local arm64 build: it needs the amd64 native runner in the workflow, and until that has run it is pending, not passed.

Local verification does not publish or promote:

```bash
node --test tests/security-monitor-image.test.mjs
podman build -t localhost/security-monitor:dev images/security-monitor
podman run --rm --network none --cap-drop ALL --security-opt no-new-privileges \
  --entrypoint node localhost/security-monitor:dev /opt/security-monitor-runtime/smoke-runtime.mjs
```

## Umami agent supply chain

Umami 3.4.1 is compiled from its checksum-pinned upstream source plus the
explicit `login-query-cache` and `metadata-assets` source patches with
`BASE_PATH=/base-agent-additional-server/umamiAgent/3000`. This matches the
Router publication. The UmamiAgent ingress restores that prefix after Router
forwarding, while Next listens only on `127.0.0.1:3001` behind the agent's port
3000 ingress. A runtime environment change cannot substitute for this
build-time Next configuration.

The image is self-contained. Every `FROM` is a public image pinned by digest;
no stage builds on, or copies from, an earlier `assistos/umami-agent` image.
`images/umami-agent/sources.lock.json` (schema 3) records every selected image,
source archive, source lockfile, package-manager artifact, and downloaded
binary. No workflow input can override those selections.

| Input | Immutable selection | Contract |
| --- | --- | --- |
| Build and Node runtime | `docker.io/library/node:22.23.4-alpine3.24@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202` | The index, both native manifests, and both image configs are pinned and re-verified by the publish workflow. Node, npm, and the `libstdc++` and `libgcc` libraries Node links against are copied into the runtime. |
| PostgreSQL runtime | `docker.io/library/postgres:18.6-alpine3.24@sha256:123b17998ccaf47e53b502e8c6a1e79afd8f579c6f3eec83c563da026f957395` | Same pinning. PostgreSQL stays on major 18 and on Alpine (musl), so a data directory initialized by the earlier Alpine 18.4 image needs no dump or restore. The runtime keeps this image's root filesystem but none of its configuration: no entrypoint, volume, stop signal, `PGDATA`, or locale variable. This image provides `gosu`; `su-exec` is a link to it with the same `user[:group] command` invocation. |
| One Alpine release | 3.24.4 | The two images above must report the same `/etc/alpine-release`, checked at build time in both stages and against the lock. |
| Umami source | `umami-software/umami` commit `559e3c607c23d2c72d9bd4f6481bda428255323c` (3.4.1), with the recorded login and metadata patches | The archive and original source hashes are verified before patching. Each patch script and every resulting source file hash are pinned separately before the upstream `build:docker` script runs. |
| Package manager | pnpm 12.3.4, from the `@pnpm/exe.linux-x64-musl` or `@pnpm/exe.linux-arm64-musl` npm tarball | pnpm 12 is a native executable. Each tarball is pinned by SHA-256 (and the registry's SHA-512 integrity is recorded). Dependencies install with `--frozen-lockfile` against the pinned upstream `pnpm-lock.yaml`. |
| Prisma schema engine | Prisma 7.10.0, engines revision `0edf323efd1d98336f3f0a68684b56f689b900d3` | Prisma's `@prisma/engines` postinstall downloads `schema-engine` from `binaries.prisma.sh` and ignores a failed download. The lock pins the SHA-256 of the installed binary for each architecture; the build and the seal fail unless exactly that file is installed. |
| GeoIP | `/app/geo/GeoLite2-City.mmdb` from `docker.umami.is/umami-software/umami:3.4.1@sha256:e69d1a7932e9dab0fc523edc7be1f3a53f3c261f57856fc2167ae74a8fc022e8` | Upstream `SKIP_BUILD_GEO=1` avoids a mutable download. The database is copied unchanged from the pinned upstream image and its SHA-256 (`3c884a44...`) is pinned and checked again at the seal. See `dependencies.md` for the licence note. |

The Next build still fetches the Inter font through `next/font/google`, as the
earlier builds did. That fetch is not pinned; the native proof loads every
`/_next/` script, stylesheet, and font the login HTML references under the
compiled prefix (requiring at least one script and one stylesheet, not a font).

The final stage installs the source-built standalone server, static assets,
public files, scripts, Prisma artifacts, the workspace packages, and the pruned
production dependencies under `/app`. `/app/ploinky-umami-build.json`
(`ploinky.umami-build/v1`, `version` `3.4.1`) binds the compiled base path,
upstream source revision, applied patch identities and receipt, lockfile,
server, tracker, GeoIP, base images, and schema-engine hashes. The seal also
checks the actual patched build source. The image carries the source lock at
`/usr/local/share/ploinky/umami-agent-sources.json`. It contains no Bun and no
`umami-mcp`; the built-in MCP endpoint of Umami 3.4 replaces it.

The login patch cancels only an outstanding `['login']` verification and seeds
that query with the successful login response's user before publishing the user
or navigating. Without it, the verification that already failed on the login
page keeps its 401 in the query cache and the next page reloads the login. Each
native build executes the actual original and patched submit handlers against
its frozen Query Core 5.102.8 dependency, proving both failure cases,
preservation of unrelated queries, and that the two-factor branch is untouched.
The two-factor completion page has the same pattern and is not patched. The
image is explicitly labeled as modified upstream source.

The metadata patch prefixes the layout's six icon/manifest links, explicitly
declares the published browser configuration, and prefixes the manifest icons
and browser configuration tile, because upstream still emits root-relative
paths. Only the three pinned source files are changed before compilation.
Native runtime proof fetches all ten declared and nested metadata resources,
verifies their media types and exact source/output bytes, and requires the
unprefixed paths to return 404. No compiled asset or Router response rewriting
is used.

Publication is manual and builds on native amd64 and arm64 runners. The workflow
first verifies every pinned public base (index, native manifests, configs) and
the legacy continuity image against the lock. Each exact native digest must then
pass a network-isolated, UID 1000, capability-free runtime gate: initialize
disposable PostgreSQL, run real migrations, start Next only on loopback with
`MCP_ENABLED=1`, fetch the prefixed login, scripts/styles/fonts, and metadata
assets, verify heartbeat and authenticated API calls, and fetch the prefixed
tracker. The gate also proves the following.

| Check | Required result |
| --- | --- |
| Built-in MCP | `tools/list` on `<prefix>/mcp` returns exactly the 23 read-only tools; requests without a key or with a login token get 401; `list_websites` reports a website the key created |
| API key | An inserted test key authenticates `GET /api/websites` (200) and creates a website with an explicit id, and is refused (401 or 403) on `/api/admin/users` and `/api/me/api-keys` under the compiled base path |
| Collection | `POST <prefix>/api/send` with a browser user agent returns a cache token and creates one session row; a crawler user agent is ignored; a forwarded client address resolves to `US` through the pinned GeoIP database |
| Data-directory continuity | The pinned legacy image (`docker.io/assistos/umami-agent@sha256:d797b418...`, Umami 3.2.0) initializes a data directory and applies its migrations; the candidate then starts on it, `pg_controldata` reports the same control and catalog version, `check:db` applies the newer migrations, and the earlier rows survive |

The workflow assembles exactly those proven native manifests and their
provenance/SBOM attestations into a run-specific candidate index, and uploads
both native proofs and the immutable index. A candidate publication never moves
a tag. To promote, dispatch the workflow again with
`promote_digest=sha256:<candidate index digest>`, `candidate_run_id`, and
`candidate_attempt`, from `main`. That run builds nothing: it requires the
candidate run to be a successful dispatch of this workflow, downloads its
`umami-candidate-<run>-<attempt>` artifact, requires the artifact's digest to
equal `promote_digest`, and re-runs the native-proof and candidate-index checks
against the candidate commit's own lock. It then verifies that the digest is an `assistos/umami-agent` index of exactly
linux/amd64 and linux/arm64 (plus attestations bound to them) whose image
configs name Umami 3.4.1 and this source commit, points both `umami-stack` and
`latest` at that exact digest, and verifies both tags resolve to its bytes.
Consumers adopt the resulting immutable digest separately.

## SearchAgent runtime

`docker.io/assistos/search-agent:searxng-browser` layers Chromium, a pinned
SearXNG source revision, its Python environment, and the pinned Puppeteer
runtime onto the standard Ploinky Node image. System packages and `/opt`
content are created only while building the immutable image as root. The
published runtime restores UID/GID `1000:1000`, so enabling SearchAgent never
requires package-manager or system-directory privileges.

## RoboTeam nested Podman runtime

`docker.io/assistos/roboteam-agent:runtime` is the outer runtime for RoboTeam. It
uses the immutable official Podman stable multiarchitecture index as its
Podman 5.8.7 provider and the exact Ploinky Node multiarchitecture base recorded in
`images/roboteam-agent/sources.lock.json`. It provides Node/npm, Podman,
Bubblewrap, fuse-overlayfs, pasta, curl, Git, Bash, and ripgrep 15.1.0 (the
checksum-pinned upstream release, which OpenCode's skill, glob and grep tools need
on PATH). It contains neither a GUI nor Codex.

`docker.io/assistos/roboteam-desktop:runtime` derives from the digest-pinned
LinuxServer Ubuntu XFCE Webtop base. It contains Node/npm plus the X11, AT-SPI,
window-control, screenshot, and MCP launch support required by desktop control.
It does not contain computer-use-linux or Supergateway.
`docker.io/assistos/roboteam-browser:runtime` derives from the separate
digest-pinned LinuxServer Chromium base and contains Node/npm plus the MCP/CDP
launch service. It does not contain Playwright MCP. RoboTeam resolves these
tools and Codex at first use, prepares validated persistent generations under
its `/data/tool-cache`, and mounts exact generations read-only into the relevant
runtime. Consequently, tool releases can advance without rebuilding these large
images.

The root-owned read-only contract is
`/opt/roboteam-runtime/contract-v6`, containing `roboteam-runtime-v6` followed
by one newline. Inner image storage is configured under `/data/podman/images`
with fuse-overlayfs and `force_mask="0700"`; disposable container state stays
in `/var/lib/roboteam-podman/storage` with `transient_store` enabled. The image's
`roboteam-podman-init` helper mounts `/var/lib/roboteam-podman` as a private,
2 GiB-limited tmpfs before installation and on every service start; runroot is
`/var/lib/roboteam-podman/run`. Space is allocated on demand. This prevents
FUSE-on-FUSE writable layers and keeps conmon sockets off macOS virtiofs, allowing protected
directories and merged-/usr links in the persistent image cache. GUI images
pre-create ToolCache and Podman default mount targets, including `/install` and
`/run/secrets`, so crun does not create them through the nested overlay. SUID
namespace helpers are removed.

The `nested` smoke mode runs a real inner Alpine container through `pasta` with
private IPC and 1 GiB shared memory. It is intended for a Ploinky Box or another
runtime that supplies `SYS_ADMIN`, `NET_ADMIN`, `/dev/fuse`, and `/dev/net/tun`;
GitHub-hosted Docker does not provide the required nested mount behavior.
`scripts/smoke-roboteam-gui.mjs`, streamed to Node inside the deployed RoboTeam
container, additionally starts an isolated diagnostic Browser with real workspace
and tool-generation mounts and requires GUI HTTP 200, Chromium CDP and MCP
responses. It removes only its own diagnostic container and home, without
starting a workflow or coding agent. Its optional `--isolated-storage` mode is
for comparison against an older deployment; normal mode uses the deployed storage.

Publication runs source checks, a capability-free outer contract smoke, and
GUI runtime smokes that prove Node/npm and the launch adapters are present while
the dynamic tools are absent. It then uses Buildx and QEMU to publish amd64 and
arm64 directly under the three operator-managed `runtime` tags. The workflow does not attempt the nested smoke, use
privileged mode, or mount a host engine socket.

### Local RoboTeam development images

Development does not require publishing the three rolling tags. From the
workspace host, run one of these commands:

```bash
node container-image-builds/scripts/install-roboteam-local.mjs agent
node container-image-builds/scripts/install-roboteam-local.mjs desktop
node container-image-builds/scripts/install-roboteam-local.mjs browser
node container-image-builds/scripts/install-roboteam-local.mjs all
```

The owned Ploinky Box must already be running, and RoboTeam must be running
before a GUI target can be transferred.

The host launcher proves exact Box ownership, then executes the build inside
that Box so the outer RoboTeam image lands directly in Ploinky's Podman storage.
Desktop and browser images are streamed from the Box image store into the
running RoboTeam container's nested Podman store without a registry or an image
archive on disk. The installer accepts exactly one managed RoboTeam runtime and
finishes with `reinstall roboTeamAgent`, so active robot sessions are stopped
and subsequent sessions use the new local images. Local builds are native to
the development host architecture. Missing base images may be pulled once and
are reused afterward; the built RoboTeam images are never pulled or pushed by
this loop. The publication workflow remains the source of multiarchitecture
images.

## Node and Python Git transport

The Node and Bubblewrap images use the pinned official Node 24.20.0 Trixie
index `sha256:50c3b2f6988dfc307b86e5301d69611af31f4789bdf232863b07d3b02fe55ae0`.
Trixie's Git-linked libcurl preserves TLS 1.3 tickets with the default TLS
configuration. The images require no HTTP/1.1 override or TLS interception.
The Bubblewrap image combines Node with official Python 3.12.14 Trixie index
`sha256:78387bc3881b8273120a12ebe6c1ab22b018ccc2c9adf565ae1ac9b536e184ea`.
Python 3.12 satisfies both GPTResearcher and Open Interpreter's pinned tiktoken
wheel compatibility; distro Python 3.13 is not installed. `/usr/bin/python3`
is created only when absent and points to the official Python interpreter.
Both base indices are recorded in Bubblewrap's publication evidence.

Each native architecture gate runs `scripts/smoke-git-transport.mjs` inside
the exact published digest. The probe inventories Git's actual HTTPS helper
and linked libraries, clears inherited Git, npm, proxy and loader overrides,
and isolates Git system/global and npm user/global configuration. It requires
anonymous HTTP/2 negotiation for default and explicitly selected HTTP/2
`ls-remote`, clone and fetch against Soplang and GPTResearcher, followed by
each mode's cold npm installation of a small public Git fixture. The npm lock
must contain only that fixture and its reviewed commit; this probe never
downloads MCPSDK. JSON evidence retains operation, negotiation and response
status on failure without recording credentials or request headers.

The Node workflow builds amd64 and arm64 natively, checks tools and transport
by digest, then assembles only those successful members into a run-scoped
candidate index. It always reports the immutable candidate. Dispatching with
`promote_stable=true` additionally moves `24-trixie-tools` after those gates.
The old Bookworm tag is never reused for a Trixie image. Consumers must be
updated explicitly to the approved image digest.

## Bubblewrap runner publication

`publish-bwrap-runner.yml` accepts only exact 40-character commits for the
runner source and both consumer-source gates. There is no branch/ref fallback.
The consumer SHAs are evidence-only prepublication code selections, recorded as
`prepublication-code-only`; they do not authorize or perform manifest pinning.
Native `ubuntu-24.04` amd64 and `ubuntu-24.04-arm` jobs each build and push one
architecture by digest without moving the stable tag. Each job requires
rootless Podman and runs the digest as its default UID/GID `1000:1000`, projected
with `keep-id:uid=1000,gid=1000`, with all capabilities dropped,
`no-new-privileges`, no host namespace options, and no unconfined profile. It
records the image's effective UID/GID, capability and namespace state, SUID
inventory, Bubblewrap mode/file capabilities, platform, pinned base image,
workflow/action identity, and every exact source commit.
Set-id and file-capability inventory covers private HOME as UID1000 and the rest
of the image separately with a read-only filesystem as UID0, with capabilities
dropped and no network. Neither traversal ignores errors. Actual transport,
native policy, and provider gates always use the image's nonzero identity.

The native gate has no skip path. It requires actual empty-proc production
execution with write, read-only-system-file, sibling/source, device, and
environment boundary assertions. Private proc must either pass the same
execution checks or produce canonical capability evidence that only empty proc
is available, together with a real private-only task rejection before state or
staged-file mutation. This matches ABI 2's `private-or-empty` default without
claiming private execution on a host that forbids it. Fixed network files use
private copies and `/dev` contains only four fixed devices; the policy never
binds outer proc or relaxes container confinement. The canonical healthcheck
and a representative staged runner task must also succeed networklessly. Separate
consumer gates prepare Open Interpreter with installation-only network access,
then require its networkless terminal
`PLOINKY_OPEN_INTERPRETER_BOX_UNAVAILABLE` disposition, and perform a real
GPTResearcher cold install in a networked container followed by import,
UI/readiness, and lightweight task-adapter checks in a separate networkless
container over the same HOME-owned persisted install; no writable `/opt` mount
is provided. Installation egress is not
task-time network authority.

Only after both architecture jobs upload their digest and evidence artifacts
does the assemble job create a run-scoped candidate index from exactly those
two digests and verify exact `linux/amd64` and `linux/arm64` membership. The
candidate digest is always reported. The `node24-python-trixie` convenience
tag moves only when dispatch explicitly sets `promote_stable=true`, and only
after all prior gates; no behavioral check occurs after promotion. Consumer
manifests must use the recorded `docker.io/assistos/bwrap-runner@sha256:...`
identity, never the convenience tag. The compatibility runner intentionally
retains privilege until this native proof exists and its later consumer update
pins the approved digest. The workflow uploads both per-architecture proof
directories and an assembled candidate evidence artifact containing the exact
index, source identities, member digests, base image, workflow run, and
multiarchitecture digest.

## Ploinky Box runtime

`docker.io/assistos/ploinky-box:latest` is the primary mutable release channel
for the outer appliance. An explicit stable promotion also moves `runtime` to
the same manifest digest for compatibility with older Ploinky installations.
Candidate publication leaves both channels unchanged. The image
supports native rootless Podman only;
it requires `/dev/fuse`, `/dev/net/tun`, the explicit unmask security option,
and no engine socket, privilege, added capabilities, or unconfined seccomp
profile. The image contains Podman, fuse-overlayfs, Node 24, npm/npx, Bash, Git,
SSH, curl, ffmpeg, Python 3, process/namespace tools, cloudflared, and the
rootless Netavark/pasta helpers. Its explicit interactive-shell baseline also
includes deterministic GNU text and file tools (`find`, `grep`, `sed`, `awk`,
`diff`, `patch`), JSON and transfer tools (`jq`, `wget`, `rsync`), common
archive utilities, `less`, `file`, `which`, `tree`, `nano`/`vi`, and network
diagnostics (`ss`, `ping`, `dig`, `host`, `nslookup`, `nc`, `netstat`, `lsof`).
The Dockerfile requires every advertised command during both native builds.
Ploinky source is mounted read-only at `/opt/ploinky`; the Dockerfile copies its
canonical `ploinky-box/entrypoint/ploinky-box-entrypoint` and the three exact
native-package inputs described below. It copies no Ploinky library, lock, or
verifier module, and it does not retain Router or application source, or a
separate image-repository entrypoint implementation.

The image owns both libraries. `images/ploinky-box/prepare-libraries.mjs` is the
builder-stage packaging tool. It requires each Git checkout to be exactly the
selected commit and clean, accepts only a package that ships without an install
step (no runtime, optional, or peer dependencies), and requires every file
Ploinky consumes. It then removes only `.git`, keeps every license and notice
file, and writes a build-generated provenance record, `ploinky.box.library/v1`,
with the library, package name and version, repository, resolved default branch
(`null` for an explicit commit), and commit. The image carries no content
hash of either library, no expected-revision policy, and no image label for
them; the provenance is informational. The image's own digest is never embedded.

The MCP SDK is packaged at `/usr/local/lib/ploinky/mcp-sdk` (package
`@modelcontextprotocol/sdk`, entry `exports["."]`, imported by Ploinky as
`mcp-sdk`) with its provenance at `.ploinky-box-mcp-sdk.json` in the package
root. Box startup performs no MCP SDK Git or npm operation: it transactionally
copies the packaged library into the workspace-backed dependency cache and
repairs a missing or partial cache copy from those local bytes.

AchillesAgentLib is packaged at `/opt/ploinky-agentlib`, with its provenance at
`/usr/local/share/ploinky/agentlib/runtime-contract.json`, outside the source.
Both trees are sealed as root-owned files that the runtime user cannot modify.

The image's own smoke, `/usr/local/share/ploinky/smoke-libraries.mjs`, runs as
the unprivileged runtime user with three commands. `inspect achillesAgentLib`
and `smoke` first prove the protected package layout and every consumed entry
without importing anything, so no library code runs from a package with a wrong
layout, owner, permission, identity, or missing entry. `inspect` then imports the
consumed modules to check their exports and reports the package version and,
when present, its provenance. `smoke` imports every module and export Ploinky
consumes, including `LLMAgents/openAiAgenticResponder.mjs` (`isOptOutModel`,
`runOpenAiAgenticResponse`), the JWT signing and verification exports, and every
MCP SDK member; it then runs an offline HS256 JWT round trip and one loopback
MCP tool call over `StreamableHTTPServerTransport` and
`StreamableHTTPClientTransport`. The protected layout is root-owned, not
group- or other-writable, without Git metadata, and without symlinks, except
that AchillesAgentLib may keep symlinks whose targets stay inside its package.
`self-test` builds disposable broken copies (no responder module, each missing
responder export, an SDK entry without `StreamableHTTPClientTransport`) and
proves `smoke` rejects each with the exact missing-entry or missing-export
error, not merely any failure that mentions the name. The Dockerfile runs `smoke` and
`self-test` in the final rootfs, and publication requires both on each native
architecture.

A valid `<workspace>/achillesAgentLib` checkout mounts read-only over the image
copy and takes precedence, including its uncommitted changes; the MCP SDK still
comes from the image. If that checkout is absent, Ploinky uses the image copy
without cloning on the host. An invalid local checkout remains an error.
Ploinky does not compare the image's library commits with any revision of its
own; the supplying image identity, not a commit, identifies the libraries, so
a different image is the way to change them. See [`dependencies.md`](dependencies.md)
for the libraries' dependency and license record.

The Podman base is pinned to the immutable multiarchitecture Quay OCI index
`quay.io/podman/stable@sha256:663e0dbf407987b7db3f20d3588c283a8228db17b282d2029a482d4d47e36964`.
Node is pinned to the official Node 24 Bookworm slim multiarchitecture index
`docker.io/library/node:24-bookworm-slim@sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df`.
The cloudflared source is likewise pinned, and the Dockerfile verifies the
exact architecture-specific binary digest, version 2026.7.1, and
`--token-file` support. Both amd64 and arm64 are built on native runners.

WebTTY has no independent image or listener. Its exact `node-pty` 1.0.0
dependency is compiled in a compiler-only stage based on the pristine Box
rootfs. The distributable rootfs receives only the pruned production dependency
tree at `/usr/local/lib/ploinky/webtty/node_modules`, the self-contained probe,
and `/usr/local/share/ploinky/webtty/runtime-contract.json`. A real unprivileged
PTY probe proves absolute import, input, output, resize, exit, process identity,
and reaping during every native image build. The final stage also rejects
compiler, header, build-workspace, and npm-cache residue.

The private WebTTY native contract records schema
`ploinky.webtty.native/v1`, Node major 24/module ABI 137, architecture,
`node-pty` version, package-lock hash
`3eec51e517db1ba30c6ef523be83640cd0484b910adfa54a11692e020ea06a6a`,
the native-artifact hash, and the build source SHA. The source SHA is provenance
only; runtime compatibility never compares it.
This private capability evidence does not alter the unversioned Box marker,
image name, tags, labels, environment, volumes, entrypoint, user, workdir, or
network publication contract.

The final image is reconstructed from a prepared Podman filesystem through a
clean `FROM scratch` stage. Its metadata is exact:

| Field | Value |
| --- | --- |
| Image labels | None |
| Marker | `/etc/ploinky-box` contains exactly `assistos/ploinky-box` followed by one newline |
| User | `podman` |
| Environment | `USER=podman`, `HOME=/home/podman`, `PLOINKY_DISABLE_HOST_SANDBOX=1`, `container=oci`, `_CONTAINERS_USERNS_CONFIGURED=`, `BUILDAH_ISOLATION=chroot` |
| `PATH` | `/opt/ploinky/bin:/usr/local/bin:/usr/bin` |
| Working directory | `/` |
| Entrypoint | `/usr/local/bin/ploinky-box-entrypoint` |
| Default command | Absent |
| Declared image volumes | Absent |

The image contains no workspace path. The supervisor mounts the selected host
workspace `W` read-write at the same absolute path `W` inside the Box, and gives
each created Box `--workdir W` and `PLOINKY_WORKSPACE_ROOT=W`. The entrypoint
rejects a missing root, a working directory other than the root, or a root that
does not resolve to itself before it prepares anything. Boxes and images from
the former fixed `/workspace` layout are incompatible and must be recreated.

The host workspace, reusable image content, and pinned dependencies outlive one
outer Box. Besides the workspace bind, the supervisor bind-mounts two
workspace-backed cache directories: `.ploinky/box/dependencies` at
`/opt/ploinky/node_modules` and `.ploinky/box/images` at
`/home/podman/.local/share/ploinky-images`. The workspace and both cache binds
survive stop, destroy, replacement, and recreation.

Everything else in the inner Podman store is disposable and is discarded with
the outer Box:

| Path | Lifetime |
| --- | --- |
| `/home/podman/.local/share/ploinky-images` | Workspace-backed host bind from `.ploinky/box/images`; downloaded image content only |
| `/opt/ploinky/node_modules` | Workspace-backed host bind from `.ploinky/box/dependencies`; pinned dependency cache |
| The selected workspace path | Durable host bind at the same absolute path; user and agent data |
| `/home/podman/.local/share/containers/storage` | Box writable layer; nested container records, writable layers, and inner named volumes |
| `/tmp/storage-run-1000` | Box tmpfs; reset on every startup |

The entrypoint renders `/home/podman/.config/containers/storage.conf` before the
first inner Podman call, pointing `imagestore` at the durable cache while
`graphroot` stays on the disposable writable layer with `transient_store`
enabled. Persistent agent data therefore belongs in workspace binds, never in
inner Podman named volumes.

The first mutating call from a markerless workspace creates only an empty host
`.ploinky` identity anchor so descendants converge on the same Box. Status is
read-only. Stop uses a dedicated in-box helper and remains available when
dependency state is missing or corrupt. Outer candidate and replacement cleanup
includes anonymous volumes only.

First boot generates a mode-restricted workspace master key, validates the
selected local AgentLib mount or the image's AgentLib, and materializes the image's MCP
SDK into the dependency cache without network access. The key never crosses from
the host, is not printed, and is excluded from nested agents. It remains stable
with the host workspace because it is stored under `<workspace>/.ploinky`.
Manual key edits and in-place rotation are unsupported; a new key requires a
distinct host workspace identity and migration of non-secret data only.

The Box publishes exactly loopback TCP on the selected host port to Router
`8080` and UDP `7882` to in-box `7882`. The private core listener stays on
loopback `8081` inside the Box and is never published. Custom-port output and
health probes use the external authority while the in-box Router remains on
8080. Entrypoint transport discovery writes the route/address JSON and effective
`host_containers_internal_ip` configuration as one rollback-safe pair. Neither
runtime-owned file is present in the immutable image, including any
`containers.conf` inherited from the pinned Podman base.

Runtime-definition changes are a hard cut. Stop and explicitly destroy an
incompatible Box before recreation; foreign exact-name containers or volumes
are rejected and never adopted. The entrypoint also rejects retained managed
nested containers without deleting or importing them. Inspect retained named
volumes before any manual recovery, and do not remove them as part of the normal
destroy path.

## Ploinky box publication

Manual dispatch requires one exact 40-character Ploinky commit in `source_ref`.
`agentlib_commit` and `mcp_sdk_commit` are optional exact 40-character commits.
The prerequisite job resolves each library that has no commit input from its
remote symbolic default branch with one `git ls-remote --symref` query, run
outside any checkout with only its own repository credential, and
freezes repository, branch, and commit for both libraries as job outputs, kept
as build-input evidence (`library-inputs.json`). Neither default branch is
assumed to be `main`, a missing or malformed symbolic `HEAD` fails the run, and
an explicit commit skips resolution for that library and records no branch.
Both native builds check out only the frozen commits, so a default branch that
moves after the prerequisite job cannot split the two architectures. This
reproduces the source selection of a publication, not its bytes. The workflow
verifies that the immutable Ploinky checkout, both library checkouts, and its own
image-definition checkout are clean and at the requested revisions.
`promote_stable=false` is the default; only an explicit `true` can move `latest`
and the `runtime` compatibility alias after candidate verification.

Each native architecture job builds the frozen pair by immutable digest, pushes one image,
and runs the image's own WebTTY `--verify` probe as UID/GID 1000 with no network, no
capabilities, no new privileges, and a read-only rootfs. Its retained evidence includes the exact
image configuration, probe result, sealed contract, source-probe fingerprint,
source and workflow commits, and run/attempt identity. The selected Ploinky
source validator must accept every PTY capability, and the image probe bytes,
source SHA, package lock, native architecture, and sealed contract must match.
The same confined runtime runs the library `smoke` and `self-test` and reads
both provenance records, retained as `library-smoke.json`,
`library-self-test.json`, and `library-provenance.json`. Publication requires
passing smoke and self-test results, a smoke that checked the protected package
layout rather than relaxing it, provenance equal to the frozen selections
(repository, branch, commit) with a package name and version, and a smoke whose
required entries cover every `AGENTLIB_REQUIRED_ENTRYPOINTS` entry of the
selected Ploinky source, so a new Ploinky consumer cannot ship without smoke
coverage. Both architectures must report the same libraries. The native and
candidate proofs, the uploaded evidence, and the workflow summary record
repository, branch, commit, and package version for both libraries next to the
externally observed image digests. Missing or failing library evidence prevents
candidate publication.
These package capability checks do not execute the full Box lifecycle, sibling
repository tests, or browser E2E; those acceptance gates remain separate.

The merge job revalidates both native evidence sets, requires distinct amd64 and
arm64 digests, and proves the run-scoped
`runtime-candidate-GITHUB_RUN_ID-GITHUB_RUN_ATTEMPT` tag is unused. It creates an
index with exactly those two members and annotations binding the Ploinky and
image-definition commits, run/attempt, and native digests. It verifies the index
by immutable digest and confirms the candidate tag still has identical bytes.
The index, candidate proof, and both complete native evidence sets are retained
for 30 days. Failed native checks also retain their available diagnostics.

A separate promotion job runs only for `promote_stable=true` after the merge job
succeeds. It moves both release aliases to that already-verified immutable index
and confirms both resolve to the same digest. The candidate tag is retained,
and workflow concurrency prevents competing promotions. A candidate-only run
never writes either release alias.

### Promoting an accepted candidate

`promote_stable=true` can only promote the digest the same run just built. To
move `latest` and `runtime` to a candidate that was built earlier and has since
passed browser acceptance, dispatch `promote-ploinky-box-candidate.yml`. It has
no build step: it never builds, pulls an image, or pushes a new one, it only
re-verifies the candidate and re-tags its immutable index. It joins the
`publish-ploinky-box-image` concurrency group (`cancel-in-progress: false`), so
it cannot overlap a publication. Coordinate the release window yourself as well:
a queued unrelated promotion or a manual registry write is not prevented.

| Input | Meaning |
| --- | --- |
| `candidate_run_id`, `candidate_run_attempt` | The successful run and attempt of `publish-ploinky-box-image.yml` that built the candidate |
| `candidate_digest` | The full immutable index digest, `sha256:` plus 64 hex characters; a tag is rejected |
| `source_sha`, `image_definitions_sha` | The Ploinky commit and the image-definition commit of that run |
| `acceptance_receipt_json` | The bounded v2 receipt below |

The workflow runs only when dispatched from `refs/heads/main`; the first step of
both jobs refuses any other ref. No Buildx builder is set up (`imagetools` talks
to the registry directly, so nothing is built or pulled). GitHub keeps one
pending run per concurrency group and cancels an older pending run when a newer
one queues: that fails safe, nothing is written, and the operator re-dispatches.

The `verify` job holds no registry credential and finishes before the `promote`
job, which alone logs in. In order, `verify`:

1. Validates every input, then pins the run through `gh api
   repos/AssistOS-AI/container-image-builds/actions/runs/<id>/attempts/<n>`: the
   fixed repository (also as the head repository), the path
   `.github/workflows/publish-ploinky-box-image.yml`, a `workflow_dispatch` event,
   `completed` with `success`, the exact attempt, and `head_sha ==
   image_definitions_sha`.
2. Downloads, from that run only, the candidate artifact
   `ploinky-box-candidate-<run>-<attempt>`, both native evidence sets, and the
   frozen `ploinky-box-library-inputs-<run>-<attempt>` artifact. Each must exist
   once, unexpired, and belong to that run and head commit.
3. Checks out `image_definitions_sha` and `source_sha` without persisted
   credentials, and requires both clean and at those commits.
4. Rebuilds the publication context from the candidate's own run ID, attempt,
   Ploinky commit, image-definition commit and frozen library selections. The
   promotion run's own `GITHUB_SHA` and run ID are never used for it; they are
   recorded separately as the promotion identity. The verifier is loaded from the
   `image_definitions_sha` checkout, because its bytes are part of every saved
   proof.
5. Fetches the raw index by digest and requires `sha256(raw index) ==
   candidate_digest`, equality with the candidate artifact's index copies, and
   byte equality of the downloaded native sets with the candidate artifact's
   copy. It then runs the candidate's own `publicationContext`,
   `verifyNativeProofs` and `verifyCandidate` in a child process: that is
   candidate code, so it gets a fresh environment (no `GITHUB_OUTPUT`,
   `GITHUB_ENV`, `GITHUB_PATH`, `GITHUB_STEP_SUMMARY`, token or secret) and
   cannot patch the verifying process. Before the child starts, the parent reads
   the saved `candidate-proof.json`, both `native-proof.json` files, `digest.txt`
   and the raw evidence into memory and checks them: each `native-proof.json`
   must hash to `nativeProofSha256`, each raw file to its recorded hash, and the
   normalized `Id` of each raw `image-inspect.json` must equal that proof's
   `configDigest`. The child runs against a private temporary copy of the native
   evidence, which is deleted afterwards, and the parent compares its output only
   with that in-memory snapshot, so nothing the child writes to disk is read back
   as trusted. That covers the index
   annotations, exactly the amd64 and arm64 members, the frozen library commits,
   and the confined smoke and negative self-test.
6. Validates the acceptance receipt against the same pins.

Only then does `promote` record the previous `latest` and `runtime` indexes, log
in, and run the existing `docker buildx imagetools create --tag
docker.io/assistos/ploinky-box:latest --tag docker.io/assistos/ploinky-box:runtime
docker.io/assistos/ploinky-box@<digest>`. It then fetches both aliases' raw
indexes and requires their byte hashes to equal the accepted digest. The
confirmation runs even after a failed write; a mismatch fails the release and the
job summary lists the exact current aliases. The record (previous aliases,
accepted digest, candidate and promotion run IDs, commits, confirmation) is
uploaded as `ploinky-box-promotion-record-<run>-<attempt>`. The two-tag write is
not atomic, so a partial write is reported, and dispatching the same inputs
again completes it (`mode=complete-partial`); when both aliases already resolve
to the digest nothing is written (`mode=current`) and the confirmation still
runs. The candidate tag and artifacts are kept.

#### Acceptance receipt

The receipt is bounded (16 KiB), data-only JSON of schema
`ploinky.box.acceptance-receipt/v2`, in canonical form (keys sorted at every
level, no whitespace); the workflow rejects any other text, so the stored
evidence is exactly the validated value. A v1 receipt is refused. The receipt
binds the candidate digest, the three revisions `ploinky`, `achilles_agent_lib`
and `mcp_sdk_commit`, the complete root-free map of the frozen source inventory
(`sources`), the per-architecture engine image ID, the observed Box generations
of exactly three cohorts, and one entry per gate. All six gates are required, and
the receipt lists the six gates in this recording order:

| Gate id | Spec | Cohort | Counts |
| --- | --- | --- | --- |
| `copilot-folder-launch` | `05` | `official-release` | release gate: exactly 1 passed |
| `copilot-live-skills` | `06` | `copilot-live-skills` | prerequisite: every selected test passed, at least 1 |
| `optional-agents` | `03` (Marketplace) | `optional-defaults-and-activation` | prerequisite: every selected test passed, at least 1 |
| `onlyoffice-confidential` | `50` | `official-release` | release gate: exactly 1 passed |
| `webmeet-public-room` | `30` (public loader) | `official-release` | release gate: exactly 1 passed |
| `webmeet-room-chat` | `30` (room chat) | `official-release` | release gate: exactly 1 passed |

Every gate records its cohort, spec, the exact titles of the selected tests
(`tests`, which must include the pinned title), the `passed`, `failed`,
`skipped`, `retried` and `flaky` counts (the last four are always 0), the SHA-256
of its report, of its preflight and of its postflight, and its `started_at` and
`finished_at`. Spec `06` also records `parent_result_sha256`. The spec `03` title
is the current one, `OnlyOffice, Scribe, STT, and Umami start disabled and can be
enabled through Marketplace`.

**Sources, not typed revisions.** No revision is typed by the operator:
`--mcp-sdk-commit` and `--generation` are refused as retired. Each cohort has an
`explorer-release-bundle` manifest (`schemaVersion` 1, `kind`
`explorer-release-bundle`, `images.ploinkyBox.digest`, and `sourceInventory`
with an absolute canonical `path` and the file's `sha256`) that pins a frozen
source inventory file (`kind` `explorer-source-inventory`). `build` takes
`--release-manifest <cohort>=<file>` and `--source-inventory <cohort>=<file>`,
once for each of the three cohorts, and requires for each: the manifest's image
digest equals the engine image ID; the inventory's canonical real path equals
`sourceInventory.path` and its SHA-256 equals `sourceInventory.sha256`; and the
inventory passes the rules of Ploinky's `verifyExplorerReleaseBundle.mjs`
(exact keys, RoboTeam owned by `explorer/roboTeamAgent`, at most 64
repositories, the core repositories `achillesAgentLib`, `explorer` and
`ploinky`, repository names that are valid identities and none an AchillesCLI
alias, absolute canonical unique roots, exact 40-hex commits, the roles
`deployed-source` and `provenance-reference`, and `ploinky` and `explorer` as
deployed sources). The receipt adds that `achillesAgentLib`, `mcp-sdk` and
`Ploinky-Worker` exist with the role `provenance-reference`. The receipt
records the inventory as `sources`, a map from name to `{ commit, role }` (no
roots), and derives `revisions` from it; the validator requires each revision to
equal its `sources` entry (`ploinky`, `achillesAgentLib` and `mcp-sdk`). The
three cohorts' root-free maps must be identical (their roots may differ, so
their hashes may), and each cohort records `source_inventory_sha256`. Every
inventory root is a canonical real path (no symbolic link, no `.` or `..`
component): the runner's verifier checks this when it proves the inventory, and
the CLI re-checks `realpath(root) === root` for every root, because `build` runs
on the host where the inventory was verified, at the same paths. A root that is
not canonical or cannot be resolved there is refused before anything is built.

**Three cohorts, not one generation.** The cohort IDs are the acceptance ledger's
(a note for the receipt consumer: the receipt also requires the separate `06`
profile, which the ledger keeps outside the official cohort). Each cohort is its
own fresh Box generation, so the three `container_id` values must differ, and a
`cohorts` entry holds the generation's `container_id` and `started_at` and the
`source_inventory_sha256` of the inventory it ran against:

| Cohort | Gates | Rule |
| --- | --- | --- |
| `official-release` | `05`, `30` public, `30` room chat, `50` | one fresh Box generation |
| `copilot-live-skills` | `06` | its own fresh generation |
| `optional-defaults-and-activation` | `03` | its own fresh generation |

The generations are observed, not typed: `build` reads each gate's
`profile-preflight_codex.json`, requires every gate of a cohort to show the same
`box.containerId` and `box.startedAt`, and records that pair as the cohort. Every
gate must finish within 30 minutes of its cohort's `started_at`
(`cohort.started_at <= gate.started_at <= gate.finished_at <= cohort.started_at +
30 minutes`; exactly 30 minutes passes, 1 ms more is refused). The listing order
above is the recording order, not the execution order: the official cohort
executes `05`, `30` public, `30` room chat, `50` in that order, one gate after
the other, and the validator refuses a receipt in which a gate starts before the
previous one finished.

**Evidence contract per gate.** One gate invocation leaves one artifact
directory. `build` takes `--report <gate>=<dir>/test-results/results.json` and
`--preflight <gate>=<dir>/profile-preflight_codex.json`, once per gate, and reads
the postflight and (for `06`) the parent result from the same directory. It
requires all of the following for every gate, and reads only these keys (extra
keys are ignored):

| Artifact | Keys read |
| --- | --- |
| `profile-preflight_codex.json` | `runId`, `capturedAt`, `ledgerCoverage` (must be `selected-ledger-identities`), `generationMaxAgeMs` (an integer, at most 1 800 000), `box.containerId`, `box.startedAt`, `box.imageId` (must equal the engine image ID), `releaseBundle.sourceInventorySha256` (must equal the cohort's inventory hash), `workspaceSourceMount.source`, and `repositories`: the complete map, which must equal the cohort's inventory exactly (the same key set, each entry's `name` equal to its key, `repositoryPath` equal to the inventory `root`, and `commit` and `role` matching; no subset, no extra entry) |
| `test-results/results.json` | `config.metadata.runId`, `stats.startTime`, `stats.duration`, and the usual suite and result fields |
| `profile-postflight_codex.json` | `runId`, `capturedAt`, `exitCode` (must be the number 0), `box.containerId`, `box.startedAt`, `box.imageId`, and `releaseBundle` and `repositories`, which must equal the preflight's (and `releaseBundle.sourceInventorySha256` must equal the cohort's hash) |
| `codex-auth/parent-result.json` (`06` only) | `runId`, `code` (must be `OK`), `leakScanCoverage` (must be `proven`), `leaks` (0 or an empty list), `undecodable` (0 or an empty list), `cleanup` (an object with exactly the six keys `credentialPersisted`, `credentialRemoved`, `linksRemoved`, `sourceUnregistered`, `robotDeleted`, `folderDeleted`, each `true`; none missing, none added) |

Where the sources lie is part of the evidence: every `deployed-source` except
`ploinky` must lie under the preflight's `workspaceSourceMount.source`, and every
`provenance-reference` must lie outside it. The preflight, report and postflight (and the parent result) must carry one run
id, and no two gates may share a run id. The postflight's Box identity must equal
the preflight's. The preflight must be captured no later than the report's
`stats.startTime`, and the postflight no earlier than the report's start plus its
duration (a fractional duration rounds up to the next millisecond). `finished_at`
is the postflight's `capturedAt`, rounded up to the millisecond; `started_at` is
the report's `stats.startTime`. A gate without a postflight (the runner writes
it last, and only after exit code 0), or with a failed or incomplete parent
result for `06`, cannot be built. The `codex-auth` directory holding the parent
result must itself be a real directory, not a symbolic link or a file. The field names are this repository's reading
of the Explorer runner's artifacts; keys not listed above are never read, so
added keys are tolerated.

`build` writes the canonical text with no trailing newline, and neither
`validate` nor the workflow accepts one, so the output file is exactly the text
to dispatch. Produce it from the saved artifact directories, the manifest and
frozen inventory of each cohort and the engine's `image inspect` output of the
Box image the acceptance fixture ran (run `build` where the inventories are, at
the same paths). The retired `--generation` and `--mcp-sdk-commit` options are
refused. Both the Docker shape (`Id` as
`sha256:<hex>`) and the Podman shape (a bare 64-hex `Id`, next to `Digest`,
`RepoDigests` and `History`) are accepted, and the ID is normalized to
`sha256:<hex>` the way Ploinky's `normalizeImageId` does before it is compared
with each release manifest's Box digest and stored:

```sh
node images/ploinky-box/acceptance-receipt.mjs build \
  --candidate-digest "$PLAN_ACCEPTED_INDEX_DIGEST" \
  --image-inspect "$EVIDENCE/box-image-inspect.json" \
  --release-manifest official-release="$EVIDENCE/manifest/W/standard-release.json" \
  --source-inventory official-release="$EVIDENCE/inventory/W.json" \
  --release-manifest copilot-live-skills="$EVIDENCE/manifest/W/standard-release.json" \
  --source-inventory copilot-live-skills="$EVIDENCE/inventory/W.json" \
  --release-manifest optional-defaults-and-activation="$EVIDENCE/manifest/WO/standard-release.json" \
  --source-inventory optional-defaults-and-activation="$EVIDENCE/inventory/WO.json" \
  --report copilot-folder-launch="$EVIDENCE/official/05/test-results/results.json" \
  --preflight copilot-folder-launch="$EVIDENCE/official/05/profile-preflight_codex.json" \
  --report copilot-live-skills="$EVIDENCE/c5/06/test-results/results.json" \
  --preflight copilot-live-skills="$EVIDENCE/c5/06/profile-preflight_codex.json" \
  --report optional-agents="$EVIDENCE/optional/03/test-results/results.json" \
  --preflight optional-agents="$EVIDENCE/optional/03/profile-preflight_codex.json" \
  --report onlyoffice-confidential="$EVIDENCE/official/50/test-results/results.json" \
  --preflight onlyoffice-confidential="$EVIDENCE/official/50/profile-preflight_codex.json" \
  --report webmeet-public-room="$EVIDENCE/official/30-public/test-results/results.json" \
  --preflight webmeet-public-room="$EVIDENCE/official/30-public/profile-preflight_codex.json" \
  --report webmeet-room-chat="$EVIDENCE/official/30-media/test-results/results.json" \
  --preflight webmeet-room-chat="$EVIDENCE/official/30-media/profile-preflight_codex.json" \
  > "$EVIDENCE/acceptance-receipt.json"
```

The workflow checks that the receipt names the promoted digest, that its Ploinky
revision is `source_sha`, that its AgentLib and MCP SDK commits are the frozen
library-input commits (the unchanged candidate binding), and that each engine image ID equals the verified
`configDigest` of that architecture's image. It also validates the receipt's own
shape, cohorts and timing, and records the receipt's SHA-256 and its cohorts in
`promotion-verification.json` (schema `ploinky.box.promotion-verification/v2`).
It cannot prove that the receipt was built from real reports or that a browser
run took place: the other sources (Explorer and the rest of the inventory) are
only format-checked by the validator.
The dispatch is the authorized operator's release attestation, so retain and
inspect the raw artifact directories named by the receipt (their SHA-256 digests
are in it) before dispatching. Pass the receipt as a structured argument, for
example `-f acceptance_receipt_json="$(cat "$EVIDENCE/acceptance-receipt.json")"`;
the workflow reads every input through `env:`, never by interpolation into a
script.

## Secrets

Each publishing workflow logs in to Docker Hub as `assistos` and requires:

```sh
gh secret set DOCKERHUB_TOKEN --repo AssistOS-AI/container-image-builds
```

If the source repositories are private to the Actions runner, also configure a
read-only token that can check them out:

```sh
gh secret set SOURCE_REPO_TOKEN --repo AssistOS-AI/container-image-builds
```

Do not store Docker Hub token values in repository files.

## Manual Publishing

```sh
gh workflow run publish-ploinky-node-image.yml \
  --repo AssistOS-AI/container-image-builds \
  -f promote_stable=false

gh workflow run publish-security-firewall-agent-image.yml \
  --repo AssistOS-AI/container-image-builds \
  -f source_commit="$(git -C ../AssistOSExplorer rev-parse HEAD)"

gh workflow run publish-onlyoffice-agent-image.yml \
  --repo AssistOS-AI/container-image-builds \
  -f expected_digest="${ONLYOFFICE_INDEX_DIGEST:?Set the approved sha256 OCI-index digest}" \
  -f image_tag=9.3.1

# expected_digest is optional; when set, publication requires that index digest.
gh workflow run publish-livekit-egress-loopback.yml \
  --repo AssistOS-AI/container-image-builds \
  -f image_tag=v1.9.1-ploinky-loopback

gh workflow run publish-llm-runtime-cpu-image.yml \
  --repo AssistOS-AI/container-image-builds \
  -f llama_cpp_ref=b6412 \
  -f image_tag=cpu-arm64-smoke \
  -f platforms=linux/arm64

# Candidate: builds, proves, and assembles; moves no tag.
gh workflow run publish-umami-agent-image.yml \
  --repo AssistOS-AI/container-image-builds

# Promotion (from main): builds nothing; moves umami-stack and latest to the named, proven digest.
gh workflow run publish-umami-agent-image.yml \
  --repo AssistOS-AI/container-image-builds --ref main \
  -f promote_digest=sha256:<64 lowercase hex> \
  -f candidate_run_id=<run id> \
  -f candidate_attempt=<attempt>

gh workflow run publish-bwrap-runner.yml \
  --repo AssistOS-AI/container-image-builds \
  -f source_ref="$(git -C ../basic rev-parse HEAD)" \
  -f copilot_agents_ref="$(git -C ../copilot-agents rev-parse HEAD)" \
  -f achilles_cli_ref="$(git -C ../legacy-agents rev-parse HEAD)" \
  -f promote_stable=false

# Use a webmeet checkout at the current origin/main tip.
# LIVEKIT_EGRESS_IMAGE must be the verified patched Egress multiarchitecture
# index reference: docker.io/assistos/livekit-egress@sha256:<64 lowercase hex>.
gh workflow run publish-livekit-server-agent.yml \
  --repo AssistOS-AI/container-image-builds \
  -f source_ref="$(git -C ../webmeet rev-parse HEAD)" \
  -f egress_image="${LIVEKIT_EGRESS_IMAGE:?Set the verified patched Egress index reference}" \
  -f image_tag=webmeet-infra

gh workflow run publish-soul-gateway-image.yml \
  --repo AssistOS-AI/container-image-builds \
  -f source_ref=main \
  -f image_tag=node24-sqlite

gh workflow run publish-ploinky-box-image.yml \
  --repo AssistOS-AI/container-image-builds \
  -f source_ref="$(git -C ../ploinky rev-parse HEAD)" \
  -f promote_stable=false
# Optional exact library commits: -f agentlib_commit=<40-hex> -f mcp_sdk_commit=<40-hex>
```

`latest` and its `runtime` compatibility alias are intentionally mutable, but an
already-created Ploinky Box stays on its inspected image ID. The supervisor
consults the selected channel only when creating a missing Box or performing a
validated replacement. An incompatible image or unrecognized configuration
drift is rejected before mutation and requires an explicit destroy followed by
recreate. Moving the release channel to a different verified manifest digest is
a separately authorized registry release action, never a supervisor
transaction; the channel must not point to an incompatible image. Reuse,
status, stop, and destroy do not pull the channel.

The Node, Umami, Bubblewrap, and Ploinky Box publish workflows are manually dispatched and default
to candidate publication without stable promotion; Umami promotes only an explicit
`promote_digest`. A Ploinky Box candidate that
passed acceptance is promoted with `promote-ploinky-box-candidate.yml` (see
[Promoting an accepted candidate](#promoting-an-accepted-candidate)). Other workflows keep their
own documented triggers and source inputs.

## QA host Git bootstrap

`build-qa-git-toolchain.yml` builds a native `linux/amd64` Git 2.55.0
installation from the checksum-pinned official release in
`images/qa-git/Dockerfile`. Its Ubuntu 24.04 builder selects Ubuntu's OpenSSL
libcurl development package; the resulting HTTPS helper uses the host's
ordinary `libcurl.so.4`, without shipping or replacing TLS libraries.

The complete installation includes Git's HTTPS helpers, scripts and templates.
`RUNTIME_PREFIX` permits relocation. A clean Ubuntu 24.04 validation stage moves
the installation to a different prefix, checks helper linkage and templates,
and runs the shared default/HTTP2 Git and npm download probes before the
workflow seals its archive and provenance. The artifact is a bootstrap toolchain,
not an agent image or a host package installation.

A QA operator installs the verified archive into a versioned QA-owned directory
outside the disposable workspace and prepends its `bin` directory only to the
QA bootstrap/deployment process. Clear inherited `GIT_EXEC_PATH` and transport
settings for acceptance tests, and verify helper resolution and library linkage
on the target. Do not modify system Git, production PATH, host TLS libraries, or
system/global Git configuration. Ubuntu maintains the dynamically linked TLS
packages; updating this separate Git release requires a reviewed source pin and
a new passing artifact.

## ScriptaHub images

The agent image extends the pinned Debian `ploinky-node` base with the hosted skill runtime, native tools and verified models. ScriptaHubAgent's checkout supplies the skills, deployment helpers and reader CSS. The assets image remains a separate multiarchitecture `FROM scratch` image containing only pinned model and native files. Its exact tree is verified against the selected application checkout before the agent build copies it.

Dispatch `publish-scriptahub-assets-image.yml` with `promote_stable=false` to build and prove assets on both native architectures. Record the resulting index digest. Dispatch `publish-scriptahub-agent-image.yml` with that digest as `scripta_assets_image` and `promote_stable=false`. Each agent candidate is streamed from Docker Buildx into rootless Podman, where its config ID, architecture and labels are checked before offline proofs as uid/gid 1000 and before registry login and push. These direct Podman proofs use the existing Box label and proc prerequisites; they do not prove nested Box compatibility. The workflow checks the exact source checkout and records the commit and Git identities of the copied skills, deployment and reader CSS in image labels. Assembly requires both native proofs and matching labels. Each native job also computes the dependency fingerprint at the locked revision with a POSIX shell and Git function (the block marked `BEGIN ScriptaHub dependency fingerprint` in the workflow, executed by `tests/scriptahub-publication.test.mjs` against fixture repositories) and records it as `io.assistos.scriptahub.dependency-fingerprint`. The fingerprint hashes the Git blob ids of the files listed in the checkout's `scriptahubAgent/deployment/dependency-inputs.txt` (npm and Python lockfiles, installer scripts and the deployment helpers that install them); the list must be LF-only, sorted, free of duplicates and dot segments, include itself, and list only regular blobs, otherwise the workflow fails. The offline proofs mount the checkout read-only at `/workspace/ScriptaHubAgent` (with `WORKSPACE_PATH=/workspace`) and at `/code`, and `smoke-runtime.mjs` requires the image's `/opt/scriptahub/runtime/dependencies.json`, the label value and the fingerprint Node computes over the mounted checkout to be equal. Assembly requires the fingerprint label, like the other labels, to match across both native proofs. Set `promote_stable=true` only when the candidate is accepted; publication and deployment adoption are separate operations.

The source lock selects a committed revision supporting the hosted processing protocol and its acceptance runner, and containing `scriptahubAgent/deployment/dependency-inputs.txt`; an older lock is refused with `Source lock predates mounted skill sources`. Update the lock after committing the corresponding ScriptaHubAgent changes. With ScriptaHubAgent service code that runs skills from the mounted checkout, and once the Explorer deployment gate compares dependency fingerprints, a skill source edit that leaves the fingerprint unchanged needs no new agent image; a change to a listed dependency input does. Changes to this repository's image definition, the base image or the assets image digest are image identity rather than fingerprint inputs and still need a publication. Until both adoptions are complete, the earlier tree-equality gate still requires a new image for every skill edit. The image still contains the baked skill tree, `source.json` and the `skills-tree`, `deployment-tree` and `reader-css-blob` labels for rollback to service code that predates the mounted sources; the mounted-source sandbox does not execute that tree, and the image is not a dependencies-only image. Remove those labels only after the first publication following the Explorer adoption, when no deployment runs the earlier service code. A dirty local checkout may be validated as a content snapshot, but must not be represented as a Git revision or published under a stale lock.
