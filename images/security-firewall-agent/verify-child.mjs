import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inspectIntake, scanObjective } from '/code/tools/intake.mjs';
import { intakeRoot } from '/code/tools/intake-storage.mjs';

// A two-page positive control with enough text for a stable rendered-page classification.
function pdf() {
    const stream = (a, b) => {
        const content = `BT /F1 12 Tf 25 75 Td (${a}) Tj 0 -18 Td (${b}) Tj ET\n`;
        return `<< /Length ${content.length} >>\nstream\n${content}endstream`;
    };
    const page = contents => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contents} 0 R >>`;
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        page(5), stream('Mountain walks in spring', 'on a quiet forest path.'),
        page(7), stream('Second page contains', 'the closing remarks.'),
    ];
    let data = '%PDF-1.4\n';
    const offsets = [];
    for (const [i, object] of objects.entries()) {
        offsets.push(data.length);
        data += `${i + 1} 0 obj\n${object}\nendobj\n`;
    }
    const size = objects.length + 1;
    return Buffer.from(data + `xref\n0 ${size}\n0000000000 65535 f \n`
        + offsets.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')
        + `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${data.length}\n%%EOF\n`);
}
const hash = data => createHash('sha256').update(data).digest('hex');
const owner = 'agent:publication/firewall';
for (const [bytes, expected] of [[pdf(), 'passed'], [Buffer.from('not a PDF'), 'rejected']]) {
    const { id } = await inspectIntake(owner, { action: 'prepare', fields: {}, files: [] });
    const directory = path.join(intakeRoot, id);
    try {
        const input = { owner, fields: {}, files: [{ format: 'pdf', size: bytes.length, sha256: hash(bytes) }] };
        await fs.writeFile(path.join(directory, 'input.json'), JSON.stringify(input));
        await fs.writeFile(path.join(directory, '0'), bytes);
        await scanObjective(directory, async () => {
            await fs.copyFile(path.join(directory, 'input.json'), '/intake/input.json');
            await fs.copyFile(path.join(directory, '0'), '/intake/0');
            const digest = hash(JSON.stringify({ fields: input.fields, files: input.files }));
            const run = stage => JSON.parse(execFileSync(process.execPath, ['/opt/security-firewall/inspector/inspect.mjs', stage, digest], { encoding: 'utf8' }));
            const technical = run('inspect');
            if (technical.state !== 'passed') return technical;
            return run('classify');
        });
        const result = await inspectIntake(owner, { action: 'inspect', id });
        assert.equal(result.state, expected);
        if (expected === 'rejected') assert.ok(result.findings.some(f => f.reason === 'format-mismatch'));
        await inspectIntake(owner, { action: 'discard', id });
        await assert.rejects(fs.stat(directory), { code: 'ENOENT' });
    } finally { await fs.rm(directory, { recursive: true, force: true }); }
}
