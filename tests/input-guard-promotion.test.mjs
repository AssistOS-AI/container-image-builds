import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { validateReceipt, verifyRun, verifyProof, verifyIndex, readRegistry, snapshot, checkAliases } from '../images/input-guard-agent/verify-promotion.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = bytes => `sha256:${hash(bytes)}`;
const json = value => Buffer.from(JSON.stringify(value));
const fixture = () => {
    const receipt = { run: 123, attempt: 1, definitions: 'a'.repeat(40), source: 'b'.repeat(40), tree: 'c'.repeat(40) };
    const objects = new Map();
    const put = (kind, bytes) => { const key = digest(bytes); objects.set(`${kind}:${key}`, bytes); return key; };
    const manifests = [];
    for (const arch of ['amd64', 'arm64']) {
        const config = json({ architecture: arch, os: 'linux', config: { Labels: { 'org.opencontainers.image.revision': receipt.source, 'io.assistos.image-definitions.revision': receipt.definitions } } });
        receipt[arch] = hash(config);
        const configDigest = put('blobs', config);
        const child = json({ schemaVersion: 2, mediaType: 'application/vnd.oci.image.manifest.v1+json', config: { mediaType: 'application/vnd.oci.image.config.v1+json', digest: configDigest, size: config.length }, layers: [] });
        receipt[`${arch}Child`] = put('manifests', child);
        manifests.push({ mediaType: 'application/vnd.oci.image.manifest.v1+json', digest: receipt[`${arch}Child`], size: child.length, platform: { os: 'linux', architecture: arch } });
    }
    receipt.index = put('manifests', json({ schemaVersion: 2, mediaType: 'application/vnd.oci.image.index.v1+json', manifests }));
    const proofs = {};
    for (const arch of ['amd64', 'arm64']) {
        proofs[arch] = Buffer.from(`${'d'.repeat(64)}  lib/example.js\nindex=${receipt.index}\nchild=${receipt[`${arch}Child`]}\nsource=${receipt.source}\ndefinitions=${receipt.definitions}\n`);
        receipt[`${arch}Proof`] = hash(proofs[arch]);
    }
    const repo = { full_name: 'AssistOS-AI/container-image-builds', id: 1253346264 };
    const run = { id: receipt.run, run_attempt: receipt.attempt, head_sha: receipt.definitions, head_branch: 'main', repository: repo, head_repository: repo, event: 'workflow_dispatch', status: 'completed', conclusion: 'success', path: '.github/workflows/publish-input-guard-agent-image.yml' };
    const jobs = ['publish', 'prove (amd64, ubuntu-24.04)', 'prove (arm64, ubuntu-24.04-arm)'].map(name => ({ name, run_id: receipt.run, run_attempt: receipt.attempt, head_sha: receipt.definitions, status: 'completed', conclusion: 'success' }));
    const artifacts = ['amd64', 'arm64'].map((arch, i) => ({ id: i + 1, name: `input-guard-proof-${arch}-${receipt.run}-${receipt.attempt}`, expired: false, workflow_run: { id: receipt.run, head_sha: receipt.definitions, head_branch: 'main', repository_id: repo.id, head_repository_id: repo.id } }));
    return { receipt, run, jobs, artifacts, proofs, objects, read: async (kind, key) => objects.get(`${kind}:${key}`) };
};

test('receipt validates required pinned values', () => {
    const { receipt } = fixture();
    validateReceipt(receipt);
    for (const patch of [{ run: 0 }, { attempt: 0 }, { definitions: 'main' }, { index: 'latest' }, { amd64Proof: '' }, { source: null }]) assert.throws(() => validateReceipt({ ...receipt, ...patch }));
});

test('run, jobs and original artifacts must bind to the successful original run', () => {
    const f = fixture();
    verifyRun(f.receipt, f.run, f.jobs, f.artifacts);
    for (const patch of [{ conclusion: 'failure' }, { head_branch: 'other' }, { head_sha: 'f'.repeat(40) }, { run_attempt: 2 }, { event: 'push' }, { path: 'other' }, { head_repository: { ...f.run.head_repository, id: 9 } }]) assert.throws(() => verifyRun(f.receipt, { ...f.run, ...patch }, f.jobs, f.artifacts));
    assert.throws(() => verifyRun(f.receipt, f.run, f.jobs.slice(0, 2), f.artifacts));
    assert.throws(() => verifyRun(f.receipt, f.run, f.jobs.map((j, i) => i ? j : { ...j, conclusion: 'skipped' }), f.artifacts));
    assert.throws(() => verifyRun(f.receipt, f.run, f.jobs.map((j, i) => i ? j : { ...j, run_attempt: 2 }), f.artifacts));
    assert.throws(() => verifyRun(f.receipt, f.run, f.jobs, f.artifacts.slice(0, 1)));
    assert.throws(() => verifyRun(f.receipt, f.run, f.jobs, [...f.artifacts, f.artifacts[0]]));
    assert.throws(() => verifyRun(f.receipt, f.run, f.jobs, [{ ...f.artifacts[0], expired: true }, f.artifacts[1]]));
    assert.throws(() => verifyRun(f.receipt, f.run, f.jobs, [{ ...f.artifacts[0], workflow_run: { ...f.artifacts[0].workflow_run, head_repository_id: 9 } }, f.artifacts[1]]));
});

test('proof requires its exact bytes and bound footer', () => {
    const f = fixture();
    verifyProof(f.receipt, 'amd64', f.proofs.amd64);
    assert.throws(() => verifyProof(f.receipt, 'amd64', Buffer.concat([f.proofs.amd64, Buffer.from('x')])));
    const bad = Buffer.from(f.proofs.amd64.toString().replace(f.receipt.source, 'e'.repeat(40)));
    assert.throws(() => verifyProof({ ...f.receipt, amd64Proof: hash(bad) }, 'amd64', bad));
});

test('index binds both platforms, child manifests and image configs to receipt', async () => {
    const f = fixture();
    await verifyIndex(f.receipt, f.read);
    await assert.rejects(verifyIndex({ ...f.receipt, amd64: '0'.repeat(64) }, f.read));
    await assert.rejects(verifyIndex({ ...f.receipt, arm64Child: f.receipt.amd64Child }, f.read));
    await assert.rejects(verifyIndex(f.receipt, async (kind, key) => key === f.receipt.index ? Buffer.from('{}') : f.read(kind, key)));
    await assert.rejects(verifyIndex(f.receipt, async (kind, key) => kind === 'blobs' ? Buffer.from('{}') : f.read(kind, key)));
});

test('registry missing response is narrowly scoped and errors fail closed', async () => {
    assert.deepEqual(await readRegistry(new Response('ok')), Buffer.from('ok'));
    const missing = () => new Response(JSON.stringify({ errors: [{ code: 'MANIFEST_UNKNOWN' }] }), { status: 404 });
    assert.equal(await readRegistry(missing(), { allowMissing: true }), null);
    await assert.rejects(readRegistry(new Response('invalid', { status: 404 }), { allowMissing: true }));
    await assert.rejects(readRegistry(new Response(JSON.stringify({ errors: [{ code: 'MANIFEST_UNKNOWN' }, { code: 'UNAUTHORIZED' }] }), { status: 404 }), { allowMissing: true }));
    await assert.rejects(readRegistry(missing()));
    await assert.rejects(readRegistry(new Response(JSON.stringify({ errors: [{ code: 'UNAUTHORIZED' }] }), { status: 404 }), { allowMissing: true }));
    for (const status of [401, 403, 429, 500, 503]) {
        await assert.rejects(readRegistry(new Response('unavailable', { status }), { allowMissing: true }));
    }
});

test('bootstrap requires both aliases absent and detects preflight changes', async t => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'input-guard-bootstrap-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const f = fixture();
    const tags = { latest: null, runtime: null };
    const read = async (kind, key, options) => {
        if (!Object.hasOwn(tags, key)) return f.read(kind, key);
        if (tags[key] === null && !options?.allowMissing) throw Error('missing');
        return tags[key];
    };
    await assert.rejects(snapshot(dir, f.receipt, read));
    await snapshot(dir, f.receipt, read, true);
    const before = JSON.parse(await readFile(path.join(dir, 'before.json')));
    assert.deepEqual(before, { latest: null, runtime: null });
    await checkAliases(dir, before, read, 'preflight', true);
    tags.latest = await f.read('manifests', f.receipt.index);
    await assert.rejects(checkAliases(dir, before, read, 'preflight', true));
    await assert.rejects(snapshot(dir, f.receipt, read, true));
    tags.latest = null;
    tags.runtime = await f.read('manifests', f.receipt.index);
    await assert.rejects(checkAliases(dir, before, read, 'preflight', true));
    await assert.rejects(snapshot(dir, f.receipt, read, true), /both aliases absent/);
    tags.latest = tags.runtime;
    await assert.rejects(snapshot(dir, f.receipt, read, true), /both aliases absent/);
    await snapshot(dir, f.receipt, read);
});

test('partial promotion retains both the previous state and post-write observations, then converges on retry', async t => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'input-guard-promotion-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const f = fixture();
    const previous = json({ ...JSON.parse(await f.read('manifests', f.receipt.index)), previous: true });
    const tags = { runtime: previous, latest: null };
    const read = async (kind, key) => Object.hasOwn(tags, key) ? tags[key] : f.read(kind, key);
    await snapshot(dir, f.receipt, read);
    const before = JSON.parse(await readFile(path.join(dir, 'before.json')));
    assert.equal(before.latest, null);
    assert.equal(before.runtime, digest(previous));
    const expected = { latest: f.receipt.index, runtime: f.receipt.index };
    tags.latest = await f.read('manifests', f.receipt.index);
    await assert.rejects(checkAliases(dir, before, read, 'preflight'));
    await assert.rejects(checkAliases(dir, expected, read, 'after'));
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'after.json'))), { latest: expected.latest, runtime: before.runtime });
    await assert.rejects(checkAliases(dir, expected, async (kind, tag) => {
        if (tag === 'latest') throw Error('Network failed');
        return read(kind, tag);
    }, 'failed'));
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'failed.json'))), { latest: 'unresolved', runtime: before.runtime });
    tags.runtime = tags.latest;
    for (let i = 0; i < 2; i++) await checkAliases(dir, expected, read, 'after');
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'before.json'))), before);
});

test('a symlinked verifier must run its guards instead of silently exiting', async t => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'input-guard-verify-link-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const command = path.join(dir, 'verify.mjs');
    await symlink(fileURLToPath(new URL('../images/input-guard-agent/verify-promotion.mjs', import.meta.url)), command);
    const result = spawnSync(process.execPath, [command, 'evidence', dir], { env: {}, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Input Guard promotion refused/);
});
