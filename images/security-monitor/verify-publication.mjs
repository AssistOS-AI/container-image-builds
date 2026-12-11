import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('./', import.meta.url));
const read = path => JSON.parse(readFileSync(path, 'utf8'));
export const inputs = read(`${directory}/sources.lock.json`);
export const lockHash = createHash('sha256').update(readFileSync(`${directory}/sources.lock.json`)).digest('hex');

// Verifies the two saved native proofs before the candidate index is assembled. Each proof binds one architecture's
// image digest to the workflow revision, run, attempt, base image and lock, and carries the runtime gate's result.
export function verifyNativeProofs(root, expected) {
    assert.match(expected.workflowSha, /^[0-9a-f]{40}$/);
    assert.deepEqual(readdirSync(root).sort(), ['security-monitor-proof-amd64', 'security-monitor-proof-arm64']);
    const digests = {};
    const indexes = new Set();
    const dropped = new Set();
    for (const arch of ['amd64', 'arm64']) {
        const folder = `${root}/security-monitor-proof-${arch}`;
        const digest = readFileSync(`${folder}/digest.txt`, 'utf8').trim();
        assert.match(digest, /^sha256:[0-9a-f]{64}$/);
        const source = read(`${folder}/source-evidence.json`);
        const runtime = read(`${folder}/runtime.json`);
        const images = read(`${folder}/image-inspect.json`);
        assert.equal(source.imageDigest, digest);
        assert.equal(source.architecture, arch);
        assert.equal(source.workflowSha, expected.workflowSha);
        assert.equal(source.workflowRunId, expected.runId);
        assert.equal(source.workflowAttempt, expected.attempt);
        assert.equal(source.baseImage, inputs.baseImage);
        assert.equal(source.lockSha256, lockHash);
        assert.equal(images.length, 1);
        assert.equal(images[0].Architecture, arch);
        assert.equal(images[0].Config.User, '1000:1000');
        assert.equal(images[0].Config.Labels['org.opencontainers.image.revision'], expected.workflowSha);
        assert.equal(images[0].Config.Labels['org.opencontainers.image.source'], 'https://github.com/AssistOS-AI/container-image-builds');
        assert.ok(images[0].RepoDigests.some(value => value === `docker.io/assistos/security-monitor@${digest}`
            || value === `assistos/security-monitor@${digest}`));
        assert.equal(runtime.schema, 'assistos.security-monitor-runtime-proof/v1');
        assert.equal(runtime.ok, true);
        assert.equal(runtime.architecture, arch === 'amd64' ? 'x64' : 'arm64');
        assert.equal(runtime.uid, 1000);
        assert.equal(runtime.gid, 1000);
        assert.equal(runtime.nodeMajor, inputs.nodeMajor);
        assert.equal(runtime.offline, true);
        assert.equal(runtime.capabilities, '0000000000000000');
        assert.equal(runtime.noNewPrivileges, true);
        assert.deepEqual(runtime.networkInterfaces, ['lo']);
        assert.equal(runtime.scanner.version, `yara-x-cli ${inputs.yaraX.version}`);
        assert.equal(runtime.scanner.binarySha256, inputs.yaraX.assets[arch].binarySha256);
        assert.match(runtime.compiledRulesSha256, /^[0-9a-f]{64}$/);
        assert.match(runtime.ruleIndexSha256, /^[0-9a-f]{64}$/);
        assert.equal(runtime.rules.forge, inputs.forge.filter.keptRules);
        assert.equal(runtime.rules.reported + runtime.rules.private, inputs.forge.filter.keptRules + 1);
        assert.deepEqual({ setLevelLicence: runtime.rules.setLevelLicence, ruleLevelLicenceOnly: runtime.rules.ruleLevelLicenceOnly, noLicenceStated: runtime.rules.noLicenceStated }, inputs.forge.licenceCounts);
        assert.equal(runtime.rules.markerMatched, true);
        assert.equal(runtime.rules.plainMatched, false);
        const { packageRules, keptRules, droppedNoLicence, droppedGpl } = inputs.forge.filter;
        assert.deepEqual({ ...runtime.filter, droppedRulesSha256: undefined }, { policy: inputs.forge.filter.policy, decision: inputs.forge.filter.decision,
            packageRules, keptRules, droppedNoLicence, droppedGpl, droppedRulesSha256: undefined });
        assert.match(runtime.filter.droppedRulesSha256, /^[0-9a-f]{64}$/);
        dropped.add(runtime.filter.droppedRulesSha256);
        assert.equal(runtime.readOnly, true);
        assert.ok(runtime.licenseFiles.includes('licenses/yara-x-BSD-3-Clause.txt'));
        assert.deepEqual(runtime.scanBehaviour, { missingTargetExit: 0, missingTargetOnStderr: true, notRulesExit: 1 });
        indexes.add(runtime.ruleIndexSha256);
        digests[arch] = digest;
    }
    assert.notEqual(digests.amd64, digests.arm64);
    assert.equal(indexes.size, 1, 'Both architectures must carry the same rule index');
    assert.equal(dropped.size, 1, 'Both architectures must drop the same rules');
    return digests;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const digests = verifyNativeProofs(process.argv[2], {
        workflowSha: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
    });
    for (const [arch, digest] of Object.entries(digests)) console.log(`${arch}_digest=${digest}`);
}
