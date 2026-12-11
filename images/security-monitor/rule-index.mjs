import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Build-time helper of the Security Monitor image. It reads the YARA Forge package source and the test-only marker
// rule, drops the rules that the owner decided not to ship, and writes the filtered rule source (a build input that
// is never shipped), the rule index and the licence texts that the image ships next to the compiled rules. It makes
// no network request and starts no program. A package it cannot account for rule by rule, a source licence it does
// not recognise, or kept and dropped counts that differ from the expected ones stop the build, so a changed pin is
// reviewed instead of absorbed.
//
// The filter works per rule. A rule's effective licence is the licence it states itself (`license` or
// `malpedia_license` in its meta) when that is a real statement, otherwise the licence of its source set. A rule is
// dropped when it is under a GPL licence at either level, or when its effective licence is absent ("NO LICENSE SET",
// "N/A" or nothing). The test-only marker rule is added afterwards and is always kept.
//
//   node rule-index.mjs index <forge-package.yar> <marker-rule.yar> <output-directory> <filtered-source.yar>
//        (the expected counts are read from EXPECT_PACKAGE_RULES, EXPECT_KEPT_RULES, EXPECT_DROPPED_NO_LICENCE and
//         EXPECT_DROPPED_GPL; all four are required)
//   node rule-index.mjs version <output-file> <rule-index.json>   (pins are read from the environment, see versionRecord)
//   node rule-index.mjs check <rule-index.json> <unmatched.ndjson> [<rules.yarc> <dropped-names.txt>]
//
// `check` compares the index with what the compiled rules report as not matching an empty file
// (`yr scan -C -n -o ndjson -e <rules.yarc> <empty file>`): the two must name exactly the same rules, leaving out
// the private rules, which a scan never reports.

export const INDEX_SCHEMA = 'assistos.security-monitor-rule-index/v1';
export const VERSION_SCHEMA = 'assistos.security-monitor-version/v1';
export const FORGE_NAMESPACE = 'forge_core';
export const MARKER_NAMESPACE = 'secmon_test';
export const MARKER_RULE = 'secmon_test_marker';
export const MARKER_STRING = 'SECMON_TEST_MARKER_5b1c0e7a9d2f4f3a8c612e4b7a9d0c13';

// Order matters: the first pattern that matches names the licence.
const LICENSES = [
    { id: 'DRL-1.1', name: 'Detection Rule License 1.1', pattern: /Detection Rule License \(DRL\) 1\.1/ },
    { id: 'GPL-3.0', name: 'GNU General Public License version 3', pattern: /GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/i },
    { id: 'Apache-2.0', name: 'Apache License 2.0', pattern: /Apache License\s+Version 2\.0, January 2004/ },
    { id: 'MIT', name: 'MIT License', pattern: /Permission is hereby granted, free of charge, to any person obtaining a copy of this software/ },
    { id: 'BSD-3-Clause', name: 'BSD 3-Clause License', pattern: /Redistribution and use in source and binary forms[^]*?Neither the name of/ },
    { id: 'BSD-2-Clause', name: 'BSD 2-Clause License', pattern: /Redistribution and use in source and binary forms[^]*?Redistributions in binary form must reproduce/ },
];
export const NO_LICENSE = { id: 'NONE', name: 'No licence set by the source repository' };
export const FILTER_POLICY = 'drop rules without an effective licence and rules under a GPL licence';
export const FILTER_DECISION = 'owner decision (Daniel), 2026-12-11: YARA Forge core without the rules that state no licence and without the GPL rules';

// A rule-level `license` value that says nothing counts as no statement.
const ABSENT_STATEMENT = /^(?:|n\/a|na|none|null|unknown|no licen[sc]e(?: set)?)$/i;
const GPL_FAMILY = /GPL|GNU (?:Lesser |Affero )?General Public/i;

export function classifyLicense(text) {
    const squeezed = text.replace(/\s+/g, ' ').trim();
    if (squeezed === 'NO LICENSE SET') return NO_LICENSE;
    const found = LICENSES.find(entry => entry.pattern.test(squeezed));
    assert.ok(found, `Unrecognised source licence text: ${squeezed.slice(0, 120)}`);
    return { id: found.id, name: found.name };
}

function unquote(raw) {
    const body = raw.slice(1, -1);
    return body.replace(/\\(x[0-9a-fA-F]{2}|.)/g, (_, code) => {
        if (code.length === 3) return String.fromCharCode(parseInt(code.slice(1), 16));
        return { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' }[code] ?? `\\${code}`;
    });
}

function parseMeta(lines) {
    const meta = {};
    for (const line of lines) {
        const match = line.match(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
        if (!match) continue;
        const value = match[2].startsWith('"') ? unquote(match[2]) : match[2];
        (meta[match[1]] ??= []).push(value);
    }
    return meta;
}

const RULE_START = /^((?:(?:private|global)\s+)*)rule\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*([^{]*?))?\s*\{?\s*$/;

// Reads every rule of one YARA source file: its name, tags, modifiers and the first value of each meta key.
export function parseRules(text, lineOffset = 0) {
    const lines = text.split('\n');
    const rules = [];
    for (let i = 0; i < lines.length; i += 1) {
        const start = lines[i].match(RULE_START);
        if (!start) continue;
        let end = i + 1;
        while (end < lines.length && !/^\}\s*$/.test(lines[end])) end += 1;
        assert.ok(end < lines.length, `Rule ${start[2]} is not closed`);
        const body = lines.slice(i + 1, end);
        const metaStart = body.findIndex(line => /^\s*meta:\s*$/.test(line));
        let meta = {};
        if (metaStart >= 0) {
            let metaEnd = body.findIndex((line, index) => index > metaStart && /^\s*(?:strings|condition):\s*$/.test(line));
            if (metaEnd < 0) metaEnd = body.length;
            meta = parseMeta(body.slice(metaStart + 1, metaEnd));
        }
        rules.push({
            line: i + 1, from: i + lineOffset, to: end + lineOffset, name: start[2], modifiers: start[1].trim().split(/\s+/).filter(Boolean),
            tags: (start[3] ?? '').trim().split(/\s+/).filter(Boolean), meta,
        });
        i = end;
    }
    return rules;
}

// The package header and one comment per source repository, each followed by that repository's rules.
export function parseForgePackage(text) {
    const header = text.match(/YARA-Forge Version: (\S+)[^]*?Number of Rules: (\d+)/);
    const packageName = text.match(/ \* Name: (\S+)/)?.[1];
    assert.ok(header && packageName, 'The package header is missing');
    const lines = text.split('\n');
    const setStarts = [];
    for (let i = 0; i < lines.length - 1; i += 1) {
        if (lines[i] === '/*' && lines[i + 1] === ' * YARA Rule Set') {
            let end = i;
            while (!lines[end].includes('*/')) end += 1;
            setStarts.push({ from: i, to: end });
        }
    }
    const sets = setStarts.map((block, index) => {
        const raw = lines.slice(block.from + 2, block.to).map(line => (line.startsWith(' * ') ? line.slice(3) : line.replace(/^ \*$/, '')));
        const field = name => raw.find(line => line.startsWith(`${name}: `))?.slice(name.length + 2).trim();
        const licenseAt = raw.findIndex(line => line.trim() === 'LICENSE');
        assert.ok(licenseAt >= 0, `Rule set ${field('Repository Name')} has no LICENSE section`);
        const licenseText = raw.slice(licenseAt + 1).join('\n').trim();
        const entry = {
            repositoryName: field('Repository Name'), repository: field('Repository'), commit: field('Git Commit'),
            declaredRules: Number(field('Number of Rules')), licenseText,
            license: classifyLicense(licenseText), rules: [], headerFrom: block.from, headerTo: block.to,
        };
        assert.ok(entry.repositoryName && entry.repository && /^[0-9a-f]{40}$/.test(entry.commit ?? ''), `Rule set ${index} lacks its identity`);
        const bodyFrom = block.to + 1;
        const bodyTo = index + 1 < setStarts.length ? setStarts[index + 1].from : lines.length;
        entry.rules = parseRules(lines.slice(bodyFrom, bodyTo).join('\n'), bodyFrom);
        return entry;
    });
    return { forgeVersion: header[1], declaredRules: Number(header[2]), packageName, sets, lines };
}

const sha256 = value => createHash('sha256').update(value).digest('hex');
const first = values => values?.[0] ?? null;

// The licence a rule states in its own meta, or null when it states none.
export function statedLicense(rule) {
    const own = first(rule.meta.license) ?? first(rule.meta.malpedia_license);
    return own !== null && !ABSENT_STATEMENT.test(own.trim()) ? own : null;
}

// Keep or drop one rule of a source set. `reason` names why a dropped rule went.
export function ruleDecision(rule, set) {
    const stated = statedLicense(rule);
    if (set.license.id === 'GPL-3.0' || (stated !== null && GPL_FAMILY.test(stated))) return { keep: false, reason: 'gpl', stated };
    if (stated === null && set.license.id === NO_LICENSE.id) return { keep: false, reason: 'no-licence', stated };
    return { keep: true, reason: null, stated };
}

export function buildIndex(forgeText, markerText, forgeTag, expect = null) {
    const parsed = parseForgePackage(forgeText);
    const total = parsed.sets.reduce((sum, set) => sum + set.rules.length, 0);
    assert.equal(total, parsed.declaredRules, 'Parsed rules differ from the package header count');
    assert.equal(parsed.declaredRules, parsed.sets.reduce((sum, set) => sum + set.declaredRules, 0), 'Set counts differ from the package header');
    for (const set of parsed.sets) assert.equal(set.rules.length, set.declaredRules, `Rule count of ${set.repositoryName}`);

    const seen = new Set();
    const dropped = [];
    const droppedRanges = [];
    const counts = { packageRules: parsed.declaredRules, keptRules: 0, droppedNoLicence: 0, droppedGpl: 0 };
    const keptBySet = parsed.sets.map(set => set.rules.filter(rule => {
        assert.ok(!seen.has(rule.name), `Duplicate rule name ${rule.name}`);
        seen.add(rule.name);
        const decision = ruleDecision(rule, set);
        if (decision.keep) { counts.keptRules += 1; return true; }
        if (decision.reason === 'gpl') counts.droppedGpl += 1; else counts.droppedNoLicence += 1;
        dropped.push(rule.name);
        droppedRanges.push([rule.from, rule.to]);
        return false;
    }));
    if (expect) assert.deepEqual(counts, expect, 'The kept and dropped rule counts differ from the expected ones');
    assert.equal(counts.keptRules + counts.droppedNoLicence + counts.droppedGpl, counts.packageRules);

    const licenseFiles = new Map();
    const sets = [];
    const rules = [];
    parsed.sets.forEach((set, setIndex) => {
        const kept = keptBySet[setIndex];
        if (kept.length === 0) return;
        let file = null;
        if (set.license.id !== NO_LICENSE.id) {
            assert.notEqual(set.license.id, 'GPL-3.0', 'A kept rule must not come from a GPL set');
            const hash = sha256(set.licenseText).slice(0, 12);
            file = `licenses/${set.license.id}-${hash}.txt`;
            licenseFiles.set(file, `${set.licenseText}\n`);
        }
        sets.push({
            repositoryName: set.repositoryName, repository: set.repository, commit: set.commit,
            license: set.license.id, licenseName: set.license.name, licenseFile: file, rules: kept.length,
        });
        for (const rule of kept) {
            rules.push({
                namespace: FORGE_NAMESPACE, name: rule.name, id: first(rule.meta.id), author: first(rule.meta.author),
                license: set.license.id, licenseUrl: first(rule.meta.license_url), licenseFile: file,
                ruleLicense: statedLicense(rule),
                set: set.repositoryName, source: first(rule.meta.source_url), reference: first(rule.meta.reference),
                tags: rule.tags, private: rule.modifiers.includes('private'),
            });
        }
    });

    const marker = parseRules(markerText);
    assert.equal(marker.length, 1);
    assert.equal(marker[0].name, MARKER_RULE);
    assert.ok(markerText.includes(`"${MARKER_STRING}"`));
    rules.push({
        namespace: MARKER_NAMESPACE, name: MARKER_RULE, id: null, author: first(marker[0].meta.author),
        license: 'test-only', licenseUrl: null, licenseFile: null, ruleLicense: first(marker[0].meta.license), set: 'security-monitor image test rule',
        source: 'images/security-monitor/secmon-test-marker.yar', reference: null,
        tags: marker[0].tags, private: false,
    });
    assert.equal(rules.length, counts.keptRules + 1);

    // The rule source that is compiled: the package without the dropped rules, byte for byte otherwise.
    // A source set that lost every rule also loses its header comment, which carries its licence text.
    parsed.sets.forEach((set, setIndex) => { if (keptBySet[setIndex].length === 0) droppedRanges.push([set.headerFrom, set.headerTo]); });
    const droppedLines = new Set(droppedRanges.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, offset) => from + offset)));
    const filteredSource = parsed.lines.filter((_, number) => !droppedLines.has(number)).join('\n');
    dropped.sort();
    const index = {
        schema: INDEX_SCHEMA,
        forge: { tag: forgeTag, package: parsed.packageName, version: parsed.forgeVersion, ruleCount: parsed.declaredRules, keptRules: counts.keptRules },
        filter: {
            policy: FILTER_POLICY, decision: FILTER_DECISION, ...counts,
            droppedRulesSha256: sha256(`${dropped.join('\n')}\n`),
        },
        namespaces: { [FORGE_NAMESPACE]: 'YARA Forge package, filtered', [MARKER_NAMESPACE]: 'test-only marker rule' },
        ruleCount: rules.length, sets, rules,
    };
    return { index, licenseFiles, filteredSource, droppedNames: dropped };
}

export function verifyCompiledAgainstIndex(index, ndjson) {
    const compiled = new Set();
    for (const line of ndjson.split('\n').filter(Boolean)) {
        for (const rule of JSON.parse(line).rules) {
            const key = `${rule.namespace}:${rule.identifier}`;
            assert.ok(!compiled.has(key), `The compiled rules list ${key} twice`);
            compiled.add(key);
        }
    }
    // A private rule is compiled but never reported by a scan, so only the other rules can be compared.
    assert.equal(new Set(index.rules.map(rule => `${rule.namespace}:${rule.name}`)).size, index.ruleCount, 'The index lists a rule twice');
    const indexed = new Set(index.rules.filter(rule => !rule.private).map(rule => `${rule.namespace}:${rule.name}`));
    const missingFromCompiled = [...indexed].filter(key => !compiled.has(key));
    const missingFromIndex = [...compiled].filter(key => !indexed.has(key));
    assert.deepEqual({ missingFromCompiled: missingFromCompiled.slice(0, 5), missingFromIndex: missingFromIndex.slice(0, 5) },
        { missingFromCompiled: [], missingFromIndex: [] }, 'The index and the compiled rules name different rules');
    return compiled.size;
}

// None of the dropped rules may be present, as a whole identifier, in the bytes of the compiled rules.
export function verifyDroppedAbsent(compiledBytes, droppedNames) {
    const text = compiledBytes.toString('latin1');
    const present = droppedNames.filter(name => new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`).test(text));
    assert.deepEqual(present.slice(0, 5), [], 'Dropped rules are present in the compiled rules');
    return droppedNames.length;
}

export function versionRecord(env, index) {
    const required = ['BASE_IMAGE', 'YARA_X_VERSION', 'YARA_X_ASSET', 'YARA_X_ASSET_SHA256', 'YARA_X_BINARY_SHA256', 'YARA_X_LICENSE_SHA256',
        'FORGE_TAG', 'FORGE_ASSET', 'FORGE_ASSET_SHA256', 'FORGE_MEMBER_SHA256', 'COMPILED_RULES_SHA256', 'RULE_INDEX_SHA256', 'RULE_COUNT'];
    for (const key of required) assert.match(env[key] ?? '', /^\S+$/, `${key} is not set`);
    for (const key of required.filter(name => name.endsWith('SHA256'))) assert.match(env[key], /^[0-9a-f]{64}$/, key);
    assert.equal(index?.filter?.policy, FILTER_POLICY, 'The rule index carries no filter record');
    assert.equal(Number(env.RULE_COUNT), index.ruleCount);
    return {
        schema: VERSION_SCHEMA, baseImage: env.BASE_IMAGE,
        yaraX: { version: env.YARA_X_VERSION, asset: env.YARA_X_ASSET, assetSha256: env.YARA_X_ASSET_SHA256,
            binarySha256: env.YARA_X_BINARY_SHA256, licenseSha256: env.YARA_X_LICENSE_SHA256 },
        forge: { tag: env.FORGE_TAG, asset: env.FORGE_ASSET, assetSha256: env.FORGE_ASSET_SHA256, memberSha256: env.FORGE_MEMBER_SHA256 },
        ruleFilter: index.filter,
        compiledRulesSha256: env.COMPILED_RULES_SHA256, ruleIndexSha256: env.RULE_INDEX_SHA256, ruleCount: Number(env.RULE_COUNT),
    };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [command, ...args] = process.argv.slice(2);
    if (command === 'index') {
        const [forgePath, markerPath, outputDir, filteredPath] = args;
        const names = { packageRules: 'EXPECT_PACKAGE_RULES', keptRules: 'EXPECT_KEPT_RULES', droppedNoLicence: 'EXPECT_DROPPED_NO_LICENCE', droppedGpl: 'EXPECT_DROPPED_GPL' };
        const expect = {};
        for (const [key, variable] of Object.entries(names)) {
            assert.match(process.env[variable] ?? '', /^\d+$/, `${variable} must be set`);
            expect[key] = Number(process.env[variable]);
        }
        const { index, licenseFiles, filteredSource, droppedNames } = buildIndex(readFileSync(forgePath, 'utf8'), readFileSync(markerPath, 'utf8'), process.env.FORGE_TAG, expect);
        mkdirSync(`${outputDir}/licenses`, { recursive: true });
        for (const [file, content] of licenseFiles) writeFileSync(`${outputDir}/${file}`, content);
        writeFileSync(`${outputDir}/rule-index.json`, `${JSON.stringify(index)}\n`);
        writeFileSync(filteredPath, filteredSource);
        writeFileSync(`${filteredPath}.dropped-names.txt`, `${droppedNames.join('\n')}\n`);
        console.log(JSON.stringify({ rules: index.ruleCount, ...index.filter, sets: index.sets.length, licenseFiles: licenseFiles.size }));
    } else if (command === 'version') {
        writeFileSync(args[0], `${JSON.stringify(versionRecord(process.env, JSON.parse(readFileSync(args[1], 'utf8'))), null, 2)}\n`);
    } else if (command === 'check') {
        const count = verifyCompiledAgainstIndex(JSON.parse(readFileSync(args[0], 'utf8')), readFileSync(args[1], 'utf8'));
        const absent = args[2] ? verifyDroppedAbsent(readFileSync(args[2]), readFileSync(args[3], 'utf8').split('\n').filter(Boolean)) : null;
        console.log(JSON.stringify({ compiledRules: count, droppedRulesAbsent: absent }));
    } else {
        console.error('usage: rule-index.mjs index <forge.yar> <marker.yar> <dir> <filtered.yar> | version <file> <index.json> | check <index.json> <unmatched.ndjson> [<rules.yarc> <dropped-names.txt>]');
        process.exit(2);
    }
}
