import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inputs, lockHash, verifyNativeProofs } from '../images/deep-proof-agent/verify-publication.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('runtime build context is pinned, lock-consistent, and carries no application source', () => {
    const file = read('images/deep-proof-agent/Dockerfile');
    const lines = file.split('\n').filter(line => !line.startsWith('#') && line.trim());
    assert.equal(lines[0], `FROM ${inputs.baseImage}`);
    assert.match(inputs.baseImage, /^docker\.io\/assistos\/ploinky-node@sha256:[0-9a-f]{64}$/);
    assert.equal(inputs.schema, 'assistos.deep-proof-runtime-inputs/v1');
    assert.equal(inputs.image, 'docker.io/assistos/deep-proof-agent');
    assert.deepEqual(inputs.platforms, ['linux/amd64', 'linux/arm64']);
    assert.deepEqual(Object.keys(inputs).sort(), ['baseImage', 'image', 'nodeMajor', 'packages', 'platforms', 'schema']);
    const install = file.match(/apt-get install -y --no-install-recommends\s+([^&]+?)\s+&&/s)[1].split(/[\s\\]+/).filter(Boolean);
    assert.deepEqual([...install].sort(), [...inputs.packages].sort());
    assert.deepEqual([...inputs.packages], [...inputs.packages].sort());
    assert.match(file, /^COPY sources\.lock\.json smoke-runtime\.mjs \.\/$/m);
    assert.match(file, /^WORKDIR \/opt\/deep-proof-runtime$/m);
    assert.equal(lines.at(-1), 'USER 1000:1000');
    assert.doesNotMatch(file, /^\s*(?:COPY|ADD)\s+(?!sources\.lock\.json smoke-runtime\.mjs \.\/$)/m);
    assert.doesNotMatch(file, /git clone|Axiologic|sources\/|\/code\b.*(?:COPY|ADD)|(?:COPY|ADD).*\/code\b/);
    assert.deepEqual(readdirSync(new URL('../images/deep-proof-agent/', import.meta.url)).sort(),
        ['Dockerfile', 'smoke-runtime.mjs', 'sources.lock.json', 'verify-publication.mjs']);
    assert.equal(existsSync(new URL('../images/deep-proof-agent/.dockerignore', import.meta.url)), false);
    assert.doesNotMatch(JSON.stringify(inputs), /deep-proof\.git|"revision"/, 'No private revision is a build input');
});

test('smoke gate checks identity, isolation, tools, fonts, and absent application source without a sandbox', () => {
    const smoke = read('images/deep-proof-agent/smoke-runtime.mjs');
    assert.match(smoke, /process\.getuid\(\), 1000/);
    assert.match(smoke, /process\.getgid\(\), 1000/);
    assert.match(smoke, /inputs\.nodeMajor/);
    assert.match(smoke, /CapEff:\\s\*0000000000000000/);
    assert.match(smoke, /NoNewPrivs:\\s\*1/);
    assert.match(smoke, /existsSync\('\/code'\), false/);
    for (const tool of ['bwrap', 'pdftotext', 'soffice', 'chromium']) assert.match(smoke, new RegExp(`/usr/bin/${tool}'`));
    assert.match(smoke, /DejaVu/);
    assert.doesNotMatch(smoke, /--unshare|--ro-bind|--bind|--unshare-user|userns/, 'The gate must not build a Bubblewrap sandbox');
});

test('publication builds native architectures, proves them network-isolated, and promotes only explicitly and together', () => {
    const workflow = read('.github/workflows/publish-deep-proof-agent-image.yml');
    assert.match(workflow, /IMAGE_NAME: assistos\/deep-proof-agent/);
    assert.ok(workflow.includes(`BASE_IMAGE: ${inputs.baseImage}`));
    assert.match(workflow, /sed -n '1s\/\^FROM \/\/p' images\/deep-proof-agent\/Dockerfile\)" = "\$BASE_IMAGE"/);
    assert.match(workflow, /context: images\/deep-proof-agent/);
    assert.match(workflow, /runner: ubuntu-24\.04-arm/);
    assert.match(workflow, /runner: ubuntu-24\.04\s/);
    assert.match(workflow, /push-by-digest=true/);
    assert.match(workflow, /--network=none --cap-drop=ALL --security-opt=no-new-privileges/);
    assert.match(workflow, /--entrypoint node "\$image" \/opt\/deep-proof-runtime\/smoke-runtime\.mjs/);
    assert.match(workflow, /verify-publication\.mjs/);
    assert.match(workflow, /lockSha256: createHash\('sha256'\)\.update\(fs\.readFileSync\(`\$\{root\}\/sources\.lock\.json`\)\)/);
    assert.match(workflow, /candidate-\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}/);
    assert.match(workflow, /Refusing to overwrite existing staging tag/);
    assert.match(workflow, /password: \$\{\{ secrets\.DOCKERHUB_TOKEN \}\}/);
    assert.doesNotMatch(workflow, /Axiologic|SOURCE_REPO_TOKEN|setup-qemu-action|Bizanso|bizanso/);
    assert.equal([...workflow.matchAll(/secrets\.([A-Z_]+)/g)].every(match => match[1] === 'DOCKERHUB_TOKEN'), true);
    for (const match of workflow.matchAll(/^\s*uses:\s*[^@\s]+@([^\s#]+)/gm)) assert.match(match[1], /^[0-9a-f]{40}$/);
    assert.match(workflow, /promote_stable:[^]*?default: false[^]*?type: boolean/);

    // No tag other than the run-specific candidate and the two stable tags is ever written, and only the
    // promote job (gated by the input and by the assembled candidate) writes a stable tag.
    const [beforePromote, promote] = workflow.split(/^  promote:$/m);
    assert.ok(promote, 'promote job is required');
    assert.match(promote, /if: \$\{\{ inputs\.promote_stable == true \}\}/);
    assert.match(promote, /needs: assemble/);
    assert.match(promote, /test "\$GITHUB_REF" = refs\/heads\/main/);
    assert.doesNotMatch(beforePromote, /:latest|:runtime\b|--tag "docker\.io\/\$\{IMAGE_NAME\}:(?!candidate-)/);
    const creates = [...promote.matchAll(/imagetools create([^\n]*)\\\n\s*([^\n]*)/g)];
    assert.equal(creates.length, 1);
    assert.match(creates[0][1], /--tag "docker\.io\/\$\{IMAGE_NAME\}:latest" --tag "docker\.io\/\$\{IMAGE_NAME\}:runtime"/);
    assert.match(creates[0][2], /"docker\.io\/\$\{IMAGE_NAME\}@\$\{CANDIDATE_DIGEST\}"/);
    assert.match(promote, /CANDIDATE_DIGEST: \$\{\{ needs\.assemble\.outputs\.digest \}\}/);
    assert.match(promote, /for tag in latest runtime; do/);
    assert.match(promote, /test "sha256:\$\(sha256sum "\$RUNNER_TEMP\/stable-\$\{tag\}-index\.json" \| cut -d ' ' -f1\)" = "\$CANDIDATE_DIGEST"/);
    assert.equal((workflow.match(/imagetools create/g) ?? []).length, 2);
});

function proofFixture() {
    const root = mkdtempSync(join(tmpdir(), 'deep-proof-runtime-proof-'));
    const expected = { workflowSha: '1'.repeat(40), runId: '42', attempt: '1' };
    for (const [arch, digit] of [['amd64', 'a'], ['arm64', 'b']]) {
        const folder = join(root, `deep-proof-runtime-proof-${arch}`);
        mkdirSync(folder);
        const digest = `sha256:${digit.repeat(64)}`;
        writeFileSync(join(folder, 'digest.txt'), digest);
        writeFileSync(join(folder, 'source-evidence.json'), JSON.stringify({
            imageDigest: digest, architecture: arch, workflowSha: expected.workflowSha,
            workflowRunId: expected.runId, workflowAttempt: expected.attempt,
            baseImage: inputs.baseImage, lockSha256: lockHash,
        }));
        writeFileSync(join(folder, 'image-inspect.json'), JSON.stringify([{
            Architecture: arch, RepoDigests: [`assistos/deep-proof-agent@${digest}`],
            Config: { User: '1000:1000', Labels: {
                'org.opencontainers.image.revision': expected.workflowSha,
                'org.opencontainers.image.source': 'https://github.com/AssistOS-AI/container-image-builds',
            } },
        }]));
        writeFileSync(join(folder, 'runtime.json'), JSON.stringify({
            schema: 'assistos.deep-proof-runtime-proof/v1', ok: true, architecture: arch === 'amd64' ? 'x64' : 'arm64',
            uid: 1000, gid: 1000, nodeMajor: inputs.nodeMajor, offline: true, noApplicationSource: true,
            capabilities: '0000000000000000', noNewPrivileges: true, networkInterfaces: ['lo'], fonts: ['DejaVu'],
            tools: { bwrap: 'bubblewrap 0.11', unshare: 'unshare from util-linux', pdftotext: 'pdftotext version', soffice: 'LibreOffice', chromium: 'Chromium' },
            packages: Object.fromEntries(inputs.packages.map(name => [name, '1'])),
        }));
    }
    return { root, expected };
}

test('assembly accepts only bound successful proofs from the same run and lock', () => {
    const { root, expected } = proofFixture();
    try {
        assert.deepEqual(verifyNativeProofs(root, expected), { amd64: `sha256:${'a'.repeat(64)}`, arm64: `sha256:${'b'.repeat(64)}` });
        for (const override of [{ runId: 'other' }, { attempt: '2' }, { workflowSha: '2'.repeat(40) }]) {
            assert.throws(() => verifyNativeProofs(root, { ...expected, ...override }));
        }
        const runtimePath = join(root, 'deep-proof-runtime-proof-arm64/runtime.json');
        const proof = JSON.parse(readFileSync(runtimePath));
        for (const patch of [{ ok: false }, { offline: false }, { noApplicationSource: false }, { architecture: 'x64' },
            { nodeMajor: inputs.nodeMajor + 1 }, { capabilities: '00000000000000c0' }, { fonts: [] },
            { tools: { ...proof.tools, bwrap: '' } }, { packages: { ...proof.packages, chromium: undefined } }]) {
            writeFileSync(runtimePath, JSON.stringify({ ...proof, ...patch }));
            assert.throws(() => verifyNativeProofs(root, expected));
        }
        writeFileSync(runtimePath, JSON.stringify(proof));
        const sourcePath = join(root, 'deep-proof-runtime-proof-arm64/source-evidence.json');
        const source = JSON.parse(readFileSync(sourcePath));
        for (const patch of [{ lockSha256: '0'.repeat(64) }, { baseImage: 'docker.io/assistos/ploinky-node:latest' }]) {
            writeFileSync(sourcePath, JSON.stringify({ ...source, ...patch }));
            assert.throws(() => verifyNativeProofs(root, expected));
        }
    } finally { rmSync(root, { recursive: true, force: true }); }
});
