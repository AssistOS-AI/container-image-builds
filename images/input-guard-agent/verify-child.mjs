import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inspectIntake, scanObjective } from '/code/tools/intake.mjs';
import { intakeRoot } from '/code/tools/intake-storage.mjs';

// A printed page gives the offline image classifier meaningful layout to inspect.
// A narrow strip with only two lines can be ambiguous on different CPU models.
function pdf() {
    const stream = (title, lines) => {
        const body = lines.map(line => `0 -18 Td (${line}) Tj`).join('\n');
        const content = `BT /F1 17 Tf 30 380 Td (${title}) Tj /F1 11 Tf 0 -12 Td\n${body}\nET\n`;
        return `<< /Length ${content.length} >>\nstream\n${content}endstream`;
    };
    const page = contents => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 420] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contents} 0 R >>`;
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        page(5), stream('Mountain walks in spring', [
            'The morning began on a quiet forest path. The trees',
            'had just put out their leaves, and the light fell in small',
            'patches on the moss. We stopped at the first bend to',
            'listen to a thrush singing above the stream.',
            'The path followed the water for a while and then',
            'turned toward the meadow. There the first flowers of',
            'the season stood among the grasses. A wooden sign',
            'marked the way to a small bridge over the brook.',
            'We sat on the bank with our notebooks open and',
            'drew the branches of a willow. A breeze moved the',
            'leaves and made the reflections ripple. By noon the',
            'clouds had lifted from the ridge above the valley.',
            'From the bridge we could see the village clock and',
            'a row of bright roofs beyond the fields. We packed',
            'our pencils and set off toward the orchard.',
        ]),
        page(7), stream('The orchard trail', [
            'The second part of the walk led through an orchard',
            'where the apple trees were in bloom. The grass was',
            'still wet in the shade. Bees moved from one cluster',
            'of flowers to another in the afternoon sunshine.',
            'At the edge of the orchard a low stone wall ran',
            'beside the lane. Beyond it lay gardens with straight',
            'rows of peas and beans. A gardener was watering',
            'the seedlings beside the open greenhouse door.',
            'The last mile brought us back to the village square.',
            'We found a bench under a chestnut tree and spread',
            'our drawings out on the table. The shape of the hill',
            'was easy to recognize from either side of the valley.',
            'For our closing remarks we wrote down the names',
            'of the flowers we had seen and the date of the first',
            'apple blossoms along the lane.',
        ]),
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
const owner = 'agent:publication/input-guard';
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
            const run = stage => JSON.parse(execFileSync(process.execPath, ['/opt/input-guard/inspector/inspect.mjs', stage, digest], { encoding: 'utf8' }));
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
