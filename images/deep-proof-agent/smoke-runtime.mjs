import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

// Runtime gate of the Deep Proof runtime image. The publication workflow runs it as
// `docker run --rm --network=none --cap-drop=ALL --security-opt=no-new-privileges --entrypoint node <image>
//  /opt/deep-proof-runtime/smoke-runtime.mjs` and saves the JSON it prints. It proves that the programs the
// agent's locked box starts exist and answer, that the process is UID/GID 1000 and fully unprivileged, and
// that no application source is in the image. It never creates a Bubblewrap sandbox: that needs privileges
// the gate withholds, and `npm run test:container` of the Deep Proof checkout exercises the box itself.
const inputs = JSON.parse(fs.readFileSync(new URL('./sources.lock.json', import.meta.url), 'utf8'));

assert.equal(process.platform, 'linux');
assert.equal(process.getuid(), 1000, 'The agent must run as UID 1000');
assert.equal(process.getgid(), 1000, 'The agent must run as GID 1000');
assert.equal(Number(process.versions.node.split('.')[0]), inputs.nodeMajor, 'Unexpected Node major version');
const status = fs.readFileSync('/proc/self/status', 'utf8');
assert.match(status, /^CapEff:\s*0000000000000000$/m, 'The gate must run with every capability dropped');
assert.match(status, /^NoNewPrivs:\s*1$/m, 'The gate must run with no-new-privileges');
const networkInterfaces = Object.keys(os.networkInterfaces());
assert.deepEqual(networkInterfaces, ['lo'], 'The gate must run without a network');
assert.equal(fs.existsSync('/code'), false, 'The runtime image must not contain application source');

const expectations = [
    ['/usr/bin/bwrap', ['--version'], /^bubblewrap /],
    ['/usr/bin/unshare', ['--version'], /unshare/],
    ['/usr/bin/pdftotext', ['-v'], /pdftotext/],
    ['/usr/bin/soffice', ['--version'], /LibreOffice/],
    ['/usr/bin/chromium', ['--version'], /Chromium/],
];
const tools = {};
for (const [command, args, pattern] of expectations) {
    assert.ok(fs.existsSync(command), `${command} is missing`);
    // pdftotext prints its version on stderr, so both streams are read.
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: 60000, env: { HOME: os.tmpdir(), PATH: '/usr/bin:/bin' } });
    assert.ifError(result.error);
    assert.equal(result.status, 0, `${command} ${args.join(' ')} failed`);
    const output = `${result.stdout}${result.stderr}`.trim();
    assert.match(output, pattern, `${command} did not identify itself`);
    tools[command.split('/').pop()] = output.split('\n')[0];
}
for (const dir of ['/etc/fonts', '/etc/libreoffice']) assert.ok(fs.existsSync(dir), `${dir} is missing (the box binds it)`);
const fonts = spawnSync('/usr/bin/fc-list', [':family'], { encoding: 'utf8' });
assert.ifError(fonts.error);
assert.equal(fonts.status, 0);
assert.ok(fonts.stdout.includes('DejaVu'), 'DejaVu fonts are missing');
const packages = {};
for (const name of inputs.packages) {
    const result = spawnSync('/usr/bin/dpkg-query', ['-W', '-f=${Version}', name], { encoding: 'utf8' });
    assert.equal(result.status, 0, `package ${name} is not installed`);
    assert.ok(result.stdout.length > 0);
    packages[name] = result.stdout;
}
console.log(JSON.stringify({
    schema: 'assistos.deep-proof-runtime-proof/v1', ok: true, architecture: process.arch,
    uid: process.getuid(), gid: process.getgid(), nodeMajor: inputs.nodeMajor, offline: true, noApplicationSource: true,
    capabilities: '0000000000000000', noNewPrivileges: true, networkInterfaces,
    fonts: ['DejaVu'], tools, packages,
}));
