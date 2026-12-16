import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repository = 'AssistOS-AI/container-image-builds';
const explorer = 'AssistOS-AI/AssistOSExplorer';
const image = 'assistos/input-guard-agent';
const architectures = ['amd64', 'arm64'];
const aliases = ['latest', 'runtime'];
const commit = /^[0-9a-f]{40}$/;
const hex = /^[0-9a-f]{64}$/;
const digest = /^sha256:[0-9a-f]{64}$/;
const hash = data => createHash('sha256').update(data).digest('hex');
const oid = data => 'sha256:' + hash(data);
const artifactName = (receipt, arch) => `input-guard-proof-${arch}-${receipt.run}-${receipt.attempt}`;
const success = item => item.status === 'completed' && item.conclusion === 'success';

export function validateReceipt(receipt) {
    for (const n of [receipt.run, receipt.attempt]) assert.ok(Number.isSafeInteger(n) && n > 0);
    for (const value of [receipt.source, receipt.definitions, receipt.tree]) assert.match(value, commit);
    assert.match(receipt.index, digest);
    for (const arch of architectures) {
        assert.match(receipt[arch], hex);
        assert.match(receipt[arch + 'Proof'], hex);
        assert.match(receipt[arch + 'Child'], digest);
    }
    assert.notEqual(receipt.amd64Child, receipt.arm64Child);
    assert.notEqual(receipt.amd64, receipt.arm64);
    return receipt;
}

export function verifyRun(receipt, run, jobs, artifacts) {
    validateReceipt(receipt);
    assert.equal(run.id, receipt.run);
    assert.equal(run.run_attempt, receipt.attempt);
    assert.equal(run.repository.full_name, repository);
    assert.equal(run.head_repository.full_name, repository);
    assert.ok(Number.isSafeInteger(run.repository.id) && run.repository.id > 0);
    assert.equal(run.head_repository.id, run.repository.id);
    assert.equal(run.path, '.github/workflows/publish-input-guard-agent-image.yml');
    assert.equal(run.head_branch, 'main');
    assert.equal(run.head_sha, receipt.definitions);
    assert.equal(run.event, 'workflow_dispatch');
    assert.ok(success(run), 'The specified build attempt did not succeed');
    for (const name of ['publish', 'prove (amd64, ubuntu-24.04)', 'prove (arm64, ubuntu-24.04-arm)']) {
        const matches = jobs.filter(job => job.name === name);
        assert.equal(matches.length, 1, 'Expected one ' + name);
        const [job] = matches;
        assert.ok(success(job) && job.run_id === run.id && job.run_attempt === run.run_attempt && job.head_sha === run.head_sha,
            'Invalid build evidence for ' + name);
    }
    for (const arch of architectures) {
        const matches = artifacts.filter(item => item.name === artifactName(receipt, arch));
        assert.equal(matches.length, 1);
        const [artifact] = matches;
        assert.equal(artifact.expired, false);
        const source = artifact.workflow_run;
        assert.equal(source.id, run.id);
        assert.equal(source.head_sha, run.head_sha);
        assert.equal(source.head_branch, 'main');
        assert.equal(source.repository_id, run.repository.id);
        assert.equal(source.head_repository_id, run.repository.id);
    }
}

export function verifyProof(receipt, arch, bytes) {
    assert.ok(architectures.includes(arch));
    assert.equal(hash(bytes), receipt[arch + 'Proof']);
    const footer = [`index=${receipt.index}`, `child=${receipt[arch + 'Child']}`,
        `source=${receipt.source}`, `definitions=${receipt.definitions}`];
    assert.deepEqual(bytes.toString('utf8').trimEnd().split('\n').slice(-4), footer);
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const api = endpoint => JSON.parse(gh('api', 'repos/' + endpoint));
const pages = (endpoint, key) => JSON.parse(gh('api', '--paginate', '--slurp', 'repos/' + repository + endpoint))
    .flatMap(page => page[key]);
function checkMerged(repo, revision) {
    assert.match(revision, commit);
    assert.ok(['identical', 'ahead'].includes(api(`${repo}/compare/${revision}...main`).status), 'Unmerged commit');
}

function downloadEvidence(directory) {
    const ref = process.env.SOURCE_COMMIT;
    checkMerged(explorer, ref);
    const file = api(`${explorer}/contents/.github/qa-input-guard.json?ref=${ref}`);
    assert.equal(file.type, 'file');
    assert.equal(file.encoding, 'base64');
    const receipt = validateReceipt(JSON.parse(Buffer.from(file.content, 'base64').toString('utf8')));
    checkMerged(repository, receipt.definitions);
    checkMerged(explorer, receipt.source);
    for (const sha of [ref, receipt.source]) {
        const entry = api(`${explorer}/contents?ref=${sha}`).find(item => item.path === 'inputGuardAgent');
        assert.equal(entry.type, 'dir');
        assert.equal(entry.sha, receipt.tree, 'Input Guard source differs from the tested tree');
    }
    const runPath = '/actions/runs/' + receipt.run;
    const attemptPath = runPath + '/attempts/' + receipt.attempt;
    const run = api(repository + attemptPath);
    verifyRun(receipt, run, pages(attemptPath + '/jobs', 'jobs'), pages(runPath + '/artifacts', 'artifacts'));
    for (const arch of architectures) {
        gh('run', 'download', String(receipt.run), '--repo', repository, '--name', artifactName(receipt, arch),
            '--dir', path.join(directory, arch));
        verifyProof(receipt, arch, readFileSync(path.join(directory, arch, `proof-${arch}.txt`)));
    }
    writeFileSync(path.join(directory, 'release.json'), JSON.stringify(receipt, null, 2));
    console.log(`Accepted native proofs from ${receipt.run}/${receipt.attempt} for ${receipt.index}`);
}

export async function readRegistry(response, { allowMissing = false } = {}) {
    if (allowMissing && response.status === 404) {
        const { errors } = await response.json();
        if (Array.isArray(errors) && errors.length === 1 && errors[0].code === 'MANIFEST_UNKNOWN') return null;
    }
    assert.equal(response.status, 200, 'Registry read failed: HTTP ' + response.status);
    return Buffer.from(await response.arrayBuffer());
}

async function registryReader(authenticated = false) {
    const headers = {};
    if (authenticated) {
        assert.ok(process.env.DOCKERHUB_TOKEN, 'Registry credentials required for bootstrap');
        headers.authorization = 'Basic ' + Buffer.from('assistos:' + process.env.DOCKERHUB_TOKEN).toString('base64');
    }
    const auth = await fetch('https://auth.docker.io/token?service=registry.docker.io&scope=repository:' + image + ':pull',
        { headers, redirect: 'error', signal: AbortSignal.timeout(30000) });
    assert.ok(auth.ok, 'Registry authentication failed');
    const { token } = await auth.json();
    assert.ok(token);
    const accept = ['application/vnd.oci.image.index.v1+json', 'application/vnd.oci.image.manifest.v1+json',
        'application/vnd.docker.distribution.manifest.list.v2+json', 'application/vnd.docker.distribution.manifest.v2+json',
        'application/octet-stream'].join(', ');
    return async (kind, key, options) => {
        assert.ok(['blobs', 'manifests'].includes(kind));
        assert.ok(digest.test(key) || aliases.includes(key));
        const response = await fetch(`https://registry-1.docker.io/v2/${image}/${kind}/${key}`, {
            headers: { authorization: 'Bearer ' + token, accept }, redirect: 'manual', signal: AbortSignal.timeout(30000),
        });
        if (kind === 'blobs' && [302, 307].includes(response.status)) {
            const url = new URL(response.headers.get('location'));
            assert.equal(url.protocol, 'https:');
            // Registry blob delivery is a signed URL. Never forward the bearer token.
            return readRegistry(await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) }));
        }
        return readRegistry(response, options);
    };
}

async function object(read, kind, key) {
    assert.match(key, digest);
    const bytes = await read(kind, key);
    assert.equal(oid(bytes), key);
    return JSON.parse(bytes.toString('utf8'));
}

export function revisions(labels) {
    const source = labels['org.opencontainers.image.revision'];
    const definitions = labels['io.assistos.image-definitions.revision'];
    assert.match(source, commit);
    if (definitions !== undefined) assert.match(definitions, commit);
    return { source, definitions: definitions ?? 'legacy-unlabelled' };
}

export async function verifyIndex(receipt, read) {
    validateReceipt(receipt);
    const index = await object(read, 'manifests', receipt.index);
    assert.equal(index.manifests.length, 2);
    for (const arch of architectures) {
        const entry = index.manifests.find(child => child.platform.os === 'linux' && child.platform.architecture === arch);
        assert.equal(entry?.digest, receipt[arch + 'Child']);
        const manifest = await object(read, 'manifests', entry.digest);
        assert.equal(manifest.config.digest, 'sha256:' + receipt[arch]);
        const config = await object(read, 'blobs', manifest.config.digest);
        assert.equal(config.os, 'linux');
        assert.equal(config.architecture, arch);
        assert.deepEqual(revisions(config.config.Labels), { source: receipt.source, definitions: receipt.definitions });
    }
}

export async function snapshot(directory, receipt, read, bootstrap = false) {
    await verifyIndex(receipt, read);
    const previous = {};
    for (const tag of aliases) {
        const bytes = await read('manifests', tag, { allowMissing: tag === 'latest' || bootstrap });
        if (bytes === null && (tag === 'latest' || bootstrap)) {
            previous[tag] = null;
            continue;
        }
        previous[tag] = oid(bytes);
        writeFileSync(path.join(directory, 'previous-' + tag + '.json'), bytes);
        if (tag === 'runtime') {
            const index = JSON.parse(bytes.toString('utf8'));
            const native = index.manifests.find(c => c.platform.os === 'linux' && c.platform.architecture === 'amd64');
            const child = await object(read, 'manifests', native.digest);
            const config = await object(read, 'blobs', child.config.digest);
            previous.revisions = revisions(config.config.Labels);
        }
    }
    if (bootstrap) assert.ok(previous.latest === null && previous.runtime === null, 'Bootstrap requires both aliases absent');
    writeFileSync(path.join(directory, 'before.json'), JSON.stringify(previous, null, 2));
    console.log('Previous aliases', previous);
}

export async function checkAliases(directory, expected, read, stage, bootstrap = false) {
    const observed = {};
    for (const tag of aliases) {
        try {
            const bytes = await read('manifests', tag, { allowMissing: tag === 'latest' || (bootstrap && expected.runtime === null) });
            observed[tag] = bytes === null ? null : oid(bytes);
        } catch { observed[tag] = 'unresolved'; }
    }
    writeFileSync(path.join(directory, stage + '.json'), JSON.stringify(observed, null, 2));
    console.log(stage, observed);
    for (const tag of aliases) {
        assert.notEqual(observed[tag], 'unresolved');
        assert.equal(observed[tag], expected[tag], 'Unexpected ' + tag + ' digest');
    }
}

async function main(mode, directory) {
    assert.equal(process.env.GITHUB_REPOSITORY, repository);
    assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
    mkdirSync(directory, { recursive: true });
    if (mode === 'evidence') return downloadEvidence(directory);
    const receipt = validateReceipt(JSON.parse(readFileSync(path.join(directory, 'release.json'), 'utf8')));
    assert.ok(['true', 'false', undefined].includes(process.env.BOOTSTRAP_RUNTIME));
    const bootstrap = process.env.BOOTSTRAP_RUNTIME === 'true';
    const read = await registryReader(bootstrap && ['snapshot', 'before-write'].includes(mode));
    if (mode === 'snapshot') return snapshot(directory, receipt, read, bootstrap);
    if (mode === 'before-write') {
        await checkAliases(directory, JSON.parse(readFileSync(path.join(directory, 'before.json'), 'utf8')), read, 'preflight', bootstrap);
        appendFileSync(process.env.GITHUB_OUTPUT, `digest=${receipt.index}\n`);
        return;
    }
    assert.equal(mode, 'verify-tags');
    await checkAliases(directory, { latest: receipt.index, runtime: receipt.index }, read, 'after');
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
    main(...process.argv.slice(2)).catch(error => {
        console.error('Input Guard promotion refused:', error.message);
        process.exitCode = 1;
    });
}
