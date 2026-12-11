import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyCompiledAgainstIndex } from './rule-index.mjs';

// Runtime gate of the Security Monitor image. The publication workflow runs it as
// `docker run --rm --network=none --cap-drop=ALL --security-opt=no-new-privileges --entrypoint node <image>
//  /opt/security-monitor-runtime/smoke-runtime.mjs` and saves the JSON it prints. It proves, offline and as user 1000,
// that the scanner runs and has the pinned identity, that the compiled rules load, that the test-only marker rule
// matches a fixed string in a file under /tmp and nothing else does, that the rule index names exactly the compiled
// rules, and that the scanner, rules, index, licences and version file are root-owned and cannot be written. The
// smoke files live under the system temporary directory: /root is not writable for user 1000 outside Ploinky.
const inputs = JSON.parse(fs.readFileSync(new URL('./sources.lock.json', import.meta.url), 'utf8'));
const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const { installed } = inputs;
const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
assert.ok(arch, `Unsupported architecture ${process.arch}`);

assert.equal(process.platform, 'linux');
assert.equal(process.getuid(), 1000, 'The agent must run as UID 1000');
assert.equal(process.getgid(), 1000, 'The agent must run as GID 1000');
assert.equal(Number(process.versions.node.split('.')[0]), inputs.nodeMajor, 'Unexpected Node major version');
const status = fs.readFileSync('/proc/self/status', 'utf8');
assert.match(status, /^CapEff:\s*0000000000000000$/m, 'The gate must run with every capability dropped');
assert.match(status, /^NoNewPrivs:\s*1$/m, 'The gate must run with no-new-privileges');
const networkInterfaces = Object.keys(os.networkInterfaces());
assert.deepEqual(networkInterfaces, ['lo'], 'The gate must run without a network');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'secmon-smoke-'));
const run = (args, options = {}) => spawnSync(inputs.scanner, args, {
    encoding: 'utf8', timeout: 120000, env: { HOME: scratch, PATH: '/usr/bin:/bin' }, ...options,
});

// Identity of the scanner.
const binary = fs.lstatSync(inputs.scanner);
assert.ok(binary.isFile() && !binary.isSymbolicLink(), `${inputs.scanner} must be a regular file`);
assert.equal(sha256(inputs.scanner), inputs.yaraX.assets[arch].binarySha256, 'The scanner is not the pinned binary');
const version = run(['--version']);
assert.ifError(version.error);
assert.equal(version.status, 0);
assert.equal(version.stdout.trim(), `yara-x-cli ${inputs.yaraX.version}`);

// Root-owned, read-only installation that user 1000 cannot change.
const protectedPaths = [inputs.scanner, inputs.installDirectory, installed.compiledRules, installed.ruleIndex,
    installed.version, installed.licenseDirectory, '/opt/security-monitor-runtime', ...fs.readdirSync(installed.licenseDirectory)
        .map(name => path.join(installed.licenseDirectory, name))];
for (const target of protectedPaths) {
    const stat = fs.lstatSync(target);
    assert.equal(stat.uid, 0, `${target} must be owned by root`);
    assert.equal(stat.gid, 0, `${target} must belong to group root`);
    assert.equal(stat.mode & 0o222, 0, `${target} must not be writable by anyone`);
    assert.throws(() => fs.accessSync(target, fs.constants.W_OK), /EACCES|EROFS/, `${target} must not be writable by user 1000`);
}
assert.throws(() => fs.writeFileSync(path.join(installed.licenseDirectory, 'probe'), 'x'), /EACCES|EROFS/);
assert.throws(() => fs.writeFileSync(path.join(inputs.installDirectory, 'probe'), 'x'), /EACCES|EROFS/);
assert.throws(() => fs.writeFileSync(inputs.scanner, 'x'), /EACCES|EROFS|ETXTBSY/);

// The version file records the pins and the digests of what was built.
const versionFile = JSON.parse(fs.readFileSync(installed.version, 'utf8'));
assert.equal(versionFile.schema, 'assistos.security-monitor-version/v1');
assert.deepEqual(versionFile.yaraX, {
    version: inputs.yaraX.version, asset: inputs.yaraX.assets[arch].name, assetSha256: inputs.yaraX.assets[arch].sha256,
    binarySha256: inputs.yaraX.assets[arch].binarySha256, licenseSha256: inputs.yaraX.licenseFile.sha256,
});
assert.equal(versionFile.baseImage, inputs.baseImage);
assert.deepEqual(versionFile.forge, {
    tag: inputs.forge.tag, asset: inputs.forge.asset.name, assetSha256: inputs.forge.asset.sha256, memberSha256: inputs.forge.member.sha256,
});
assert.equal(versionFile.compiledRulesSha256, sha256(installed.compiledRules));
assert.equal(versionFile.ruleIndexSha256, sha256(installed.ruleIndex));
assert.equal(sha256(path.join(installed.licenseDirectory, 'yara-x-BSD-3-Clause.txt')), inputs.yaraX.licenseFile.sha256);

// The rule index: every rule with namespace, name, author, licence and source, and the licence texts it points to.
const index = JSON.parse(fs.readFileSync(installed.ruleIndex, 'utf8'));
assert.equal(index.schema, 'assistos.security-monitor-rule-index/v1');
assert.equal(index.forge.tag, inputs.forge.tag);
assert.equal(index.forge.package, inputs.forge.package);
assert.equal(index.forge.ruleCount, inputs.forge.filter.packageRules);
assert.equal(index.forge.keptRules, inputs.forge.filter.keptRules);
assert.equal(index.ruleCount, inputs.forge.filter.keptRules + 1);
const { decision, policy, ...filterCounts } = index.filter;
assert.deepEqual(filterCounts, { packageRules: inputs.forge.filter.packageRules, keptRules: inputs.forge.filter.keptRules,
    droppedNoLicence: inputs.forge.filter.droppedNoLicence, droppedGpl: inputs.forge.filter.droppedGpl, droppedRulesSha256: index.filter.droppedRulesSha256 });
assert.equal(policy, inputs.forge.filter.policy);
assert.equal(decision, inputs.forge.filter.decision);
assert.match(index.filter.droppedRulesSha256, /^[0-9a-f]{64}$/);
assert.equal(inputs.forge.filter.keptRules + inputs.forge.filter.droppedNoLicence + inputs.forge.filter.droppedGpl, inputs.forge.filter.packageRules);
assert.equal(index.rules.length, index.ruleCount);
assert.deepEqual(versionFile.ruleFilter, index.filter);
assert.equal(versionFile.ruleCount, index.ruleCount);
const licenseFiles = new Set(fs.readdirSync(installed.licenseDirectory).map(name => `licenses/${name}`));
const referenced = new Set(index.sets.map(set => set.licenseFile).filter(Boolean));
for (const file of referenced) assert.ok(licenseFiles.has(file), `${file} is missing`);
assert.deepEqual([...licenseFiles].filter(file => !referenced.has(file)), ['licenses/yara-x-BSD-3-Clause.txt']);
// The owner's decision: no GPL text, no GPL rule and no rule without an effective licence remain.
assert.ok(![...licenseFiles].some(file => /GPL/i.test(file)), 'A GPL licence text is shipped');
assert.ok(index.rules.every(rule => rule.license !== 'GPL-3.0' && !/GPL/i.test(rule.ruleLicense ?? '')), 'A GPL rule is indexed');
assert.ok(index.sets.every(set => set.license !== 'GPL-3.0'));
const forgeRules = index.rules.filter(rule => rule.namespace === inputs.forge.namespace);
assert.equal(forgeRules.length, inputs.forge.filter.keptRules);
for (const rule of forgeRules) {
    assert.ok(typeof rule.name === 'string' && rule.name.length > 0);
    assert.ok(typeof rule.author === 'string' && rule.author.length > 0, `${rule.name} has no author`);
    assert.ok(typeof rule.license === 'string' && typeof rule.set === 'string' && typeof rule.source === 'string', rule.name);
    assert.equal(rule.licenseFile !== null, rule.license !== 'NONE', `${rule.name}: licence file and licence disagree`);
    assert.ok(rule.license !== 'NONE' || typeof rule.ruleLicense === 'string', `${rule.name} has no effective licence`);
}
const markerEntry = index.rules.filter(rule => rule.name === inputs.marker.rule);
assert.equal(markerEntry.length, 1);
assert.equal(markerEntry[0].namespace, inputs.marker.namespace);
// A rule of a set without a licence text can still state its own licence in its meta (`license`, `malpedia_license`).
const setLevel = forgeRules.filter(rule => rule.license !== 'NONE').length;
const ruleLevelOnly = forgeRules.filter(rule => rule.license === 'NONE' && rule.ruleLicense !== null).length;
const unlicensed = forgeRules.filter(rule => rule.license === 'NONE' && rule.ruleLicense === null).length;
assert.deepEqual({ setLevelLicence: setLevel, ruleLevelLicenceOnly: ruleLevelOnly, noLicenceStated: unlicensed }, inputs.forge.licenceCounts);

// Scans under the system temporary directory. The ndjson form with namespace, meta and tags is what a parser reads.
const markerFile = path.join(scratch, 'marker.txt');
const plainFile = path.join(scratch, 'plain.txt');
const emptyFile = path.join(scratch, 'empty.txt');
fs.writeFileSync(markerFile, `prefix ${inputs.marker.string} suffix\n`);
fs.writeFileSync(plainFile, 'a file without the marker\n');
fs.writeFileSync(emptyFile, '');
const scanArgs = ['scan', '-C', '-o', 'ndjson', '--print-namespace', '--print-meta', '--print-tags', installed.compiledRules];
const hit = run([...scanArgs, markerFile]);
assert.ifError(hit.error);
assert.equal(hit.status, 0, hit.stderr);
const hitLines = hit.stdout.split('\n').filter(Boolean).map(line => JSON.parse(line));
assert.equal(hitLines.length, 1);
assert.equal(hitLines[0].path, markerFile);
assert.deepEqual(hitLines[0].rules.map(rule => `${rule.namespace}:${rule.identifier}`), [`${inputs.marker.namespace}:${inputs.marker.rule}`]);
assert.ok(hitLines[0].rules[0].meta.some(([key, value]) => key === 'author' && value === markerEntry[0].author));
assert.deepEqual(hitLines[0].rules[0].tags, ['test_only']);
const miss = run([...scanArgs, plainFile]);
assert.equal(miss.status, 0, miss.stderr);
assert.equal(miss.stdout, '', 'A file without the marker must match nothing');

// Every compiled rule is indexed and every indexed rule is compiled.
const unmatched = run(['scan', '-C', '-n', '-o', 'ndjson', '--print-namespace', installed.compiledRules, emptyFile], { maxBuffer: 64 * 1024 * 1024 });
assert.equal(unmatched.status, 0, unmatched.stderr);
// A private rule is compiled and used by other rules but a scan never reports it, so it is counted separately.
const compiledRules = verifyCompiledAgainstIndex(index, unmatched.stdout);
const privateRules = index.rules.filter(rule => rule.private).length;
assert.equal(compiledRules + privateRules, index.ruleCount);
assert.equal(compiledRules, inputs.forge.filter.keptRules + 1 - privateRules);

// Failure modes the scanner parser has to tell from "no match": a missing target is reported only on stderr, with
// exit status 0 and an empty match list; a file that is not compiled rules exits with 1.
const missing = run(['scan', '-C', '-o', 'json', installed.compiledRules, path.join(scratch, 'does-not-exist')]);
assert.equal(missing.status, 0);
assert.match(missing.stderr, /^error: can't open /);
assert.deepEqual(JSON.parse(missing.stdout).matches, []);
const notRules = path.join(scratch, 'not-rules.yarc');
fs.writeFileSync(notRules, 'not compiled rules\n');
const broken = run(['scan', '-C', '-o', 'json', notRules, markerFile]);
assert.equal(broken.status, 1);
assert.match(broken.stderr, /not a YARA-X compiled rules file/);
assert.equal(broken.stdout, '');

fs.rmSync(scratch, { recursive: true, force: true });
console.log(JSON.stringify({
    schema: 'assistos.security-monitor-runtime-proof/v1', ok: true, architecture: process.arch,
    uid: process.getuid(), gid: process.getgid(), nodeMajor: inputs.nodeMajor, offline: true,
    capabilities: '0000000000000000', noNewPrivileges: true, networkInterfaces,
    scanner: { version: version.stdout.trim(), binarySha256: inputs.yaraX.assets[arch].binarySha256 },
    compiledRulesSha256: versionFile.compiledRulesSha256, ruleIndexSha256: versionFile.ruleIndexSha256,
    filter: index.filter,
    rules: { reported: compiledRules, private: privateRules, forge: forgeRules.length, markerMatched: true, plainMatched: false, ...inputs.forge.licenceCounts },
    licenseFiles: [...licenseFiles].sort(), readOnly: true,
    scanBehaviour: { missingTargetExit: missing.status, missingTargetOnStderr: true, notRulesExit: broken.status },
}));
