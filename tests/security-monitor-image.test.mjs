import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inputs, lockHash, verifyNativeProofs } from '../images/security-monitor/verify-publication.mjs';
import {
    buildIndex, classifyLicense, parseForgePackage, parseRules, ruleDecision, verifyCompiledAgainstIndex, verifyDroppedAbsent, versionRecord,
    FILTER_POLICY,
    MARKER_NAMESPACE, MARKER_RULE, MARKER_STRING, FORGE_NAMESPACE,
} from '../images/security-monitor/rule-index.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dockerfile = read('images/security-monitor/Dockerfile');
const workflow = read('.github/workflows/publish-security-monitor-image.yml');
const smoke = read('images/security-monitor/smoke-runtime.mjs');

test('base image is the digest-pinned ploinky-node already used by this repository, in both stages, and the image ends as 1000:1000', () => {
    assert.match(inputs.baseImage, /^docker\.io\/assistos\/ploinky-node@sha256:[0-9a-f]{64}$/);
    assert.ok(dockerfile.includes(`BASE_IMAGE=${inputs.baseImage} \\\n`), 'the version file records the same base digest');
    assert.deepEqual(dockerfile.match(/^FROM .*$/gm), [`FROM ${inputs.baseImage} AS build`, `FROM ${inputs.baseImage}`]);
    const lines = dockerfile.split('\n').filter(line => !line.startsWith('#') && line.trim());
    assert.equal(lines.at(-1), 'USER 1000:1000', 'the uid:gid form is required; USER 1000 alone breaks the private home');
    assert.equal(dockerfile.match(/^USER .*$/gm).filter(line => line !== 'USER root' && line !== 'USER 1000:1000').length, 0);
    assert.equal(inputs.schema, 'assistos.security-monitor-inputs/v1');
    assert.equal(inputs.image, 'docker.io/assistos/security-monitor');
    assert.deepEqual(inputs.platforms, ['linux/amd64', 'linux/arm64']);
});

test('every download is pinned by SHA-256 in the Dockerfile and the lock, and verified before use', () => {
    const { yaraX, forge } = inputs;
    for (const value of [yaraX.assets.amd64.sha256, yaraX.assets.amd64.binarySha256, yaraX.assets.arm64.sha256, yaraX.assets.arm64.binarySha256,
        yaraX.licenseFile.sha256, forge.asset.sha256, forge.member.sha256]) assert.match(value, /^[0-9a-f]{64}$/);
    assert.equal(yaraX.version, '1.25.0');
    assert.equal(yaraX.assets.amd64.sha256, 'd41f47bf8f22fd68c70ca4d72c1d26276a81b247b23afb48acc19944ac2a3cd8');
    assert.equal(yaraX.assets.arm64.sha256, '06d73202cfccaa842c883083988812fe1e484241f563f41a2c0bfcd2d33a51c4');
    assert.equal(forge.tag, '20261206');
    assert.equal(forge.package, 'core');
    assert.equal(yaraX.assets.amd64.name, 'yara-x-v1.25.0-x86_64-unknown-linux-gnu.tar.gz');
    assert.equal(yaraX.assets.arm64.name, 'yara-x-v1.25.0-aarch64-unknown-linux-gnu.tar.gz');
    assert.equal(forge.asset.name, 'yara-forge-rules-core.zip');
    for (const asset of Object.values(yaraX.assets)) assert.equal(asset.url, `https://github.com/VirusTotal/yara-x/releases/download/v${yaraX.version}/${asset.name}`);
    assert.equal(forge.asset.url, `https://github.com/YARAHQ/yara-forge/releases/download/${forge.tag}/${forge.asset.name}`);
    assert.equal(yaraX.licenseFile.url, `https://raw.githubusercontent.com/VirusTotal/yara-x/v${yaraX.version}/LICENSE`);
    assert.match(yaraX.tagCommit, /^[0-9a-f]{40}$/);
    assert.match(forge.tagCommit, /^[0-9a-f]{40}$/);

    for (const [arch, name] of [['amd64', 'x86_64'], ['arm64', 'aarch64']]) {
        const asset = yaraX.assets[arch];
        assert.match(dockerfile, new RegExp(`${arch}\\) yara_arch=${name};\\s+yara_sha=${asset.sha256};[^;]*\\\\\\s+yara_binary_sha=${asset.binarySha256} ;;`));
    }
    assert.match(dockerfile, new RegExp(`forge_sha=${forge.asset.sha256};`));
    assert.match(dockerfile, new RegExp(`forge_member_sha=${forge.member.sha256};`));
    assert.match(dockerfile, new RegExp(`yara_license_sha=${yaraX.licenseFile.sha256};`));
    assert.match(dockerfile, /yara_asset="yara-x-v1\.25\.0-\$\{yara_arch\}-unknown-linux-gnu\.tar\.gz"/);
    assert.ok(dockerfile.includes(`https://github.com/VirusTotal/yara-x/releases/download/v${yaraX.version}/$yara_asset`));
    assert.ok(dockerfile.includes(forge.asset.url));
    assert.ok(dockerfile.includes(yaraX.licenseFile.url));
    assert.match(dockerfile, /printf '%s  %s\\n' "\$yara_sha" "\$yara_asset" "\$forge_sha" yara-forge-rules-core\.zip "\$yara_license_sha" yara-x-LICENSE\.txt \\\s+\| sha256sum --check --strict -/);
    assert.match(dockerfile, /--proto '=https' --tlsv1\.2/);
    assert.match(dockerfile, /test "\$\(tar -tzf "\$yara_asset"\)" = yr/);
    assert.match(dockerfile, /assert n == \["packages\/core\/", "packages\/core\/yara-rules-core\.yar"\]/);
    // The check order matters: nothing from a download is used before its digest is verified.
    assert.ok(dockerfile.indexOf('sha256sum --check --strict -') < dockerfile.indexOf('tar -xzf'));
    assert.ok(dockerfile.indexOf('tar -xzf') < dockerfile.indexOf('zipfile.ZipFile'));
    // No download tool or network access outside the build stage.
    const finalStage = dockerfile.split(/^FROM .*$/m).at(-1);
    assert.doesNotMatch(finalStage, /curl|wget|https?:|apt-get|npm |pip /);
    assert.equal((dockerfile.match(/\bcurl\b/g) ?? []).length, 1);
});

test('the rules are compiled in one command that cannot skip a rule, with namespaces, and the build checks its own result', () => {
    assert.equal((dockerfile.match(/\/stage\/bin\/yr compile\b/g) ?? []).length, 1);
    assert.match(dockerfile, /\/stage\/bin\/yr compile --output \/stage\/security-monitor\/rules\.yarc \\\s+forge_core:filtered-rules\.yar secmon_test:secmon-test-marker\.yar 2> compile-stderr\.txt \\\s+\|\| \{ cat compile-stderr\.txt >&2; echo "yr compile failed" >&2; exit 1; \}/);
    assert.equal(inputs.forge.namespace, FORGE_NAMESPACE);
    assert.equal(inputs.marker.namespace, MARKER_NAMESPACE);
    // Comment lines are removed by the Dockerfile parser, so only instructions are checked.
    const instructions = dockerfile.split('\n').filter(line => !/^\s*#/.test(line)).join('\n');
    assert.doesNotMatch(instructions, /--ignore-invalid-rules|--ignore-module|yr (?:compile|scan)[^\n;]*\s-[Iw]\s|--relaxed-re-syntax|--disable-warnings|\|\| true|set \+e/,
        'a package or rule that does not compile under YARA-X must fail the build');
    assert.match(dockerfile, /^RUN set -eux; \\$/m);
    assert.match(dockerfile, /node rule-index\.mjs index yara-rules-core\.yar secmon-test-marker\.yar \/stage\/security-monitor filtered-rules\.yar/);
    // The compiled source is the filtered one, never the package as downloaded, and the filter runs before the compile.
    assert.doesNotMatch(dockerfile, /forge_core:yara-rules-core\.yar/);
    assert.ok(dockerfile.indexOf('node rule-index.mjs index') < dockerfile.indexOf('/stage/bin/yr compile'));
    // The expected kept and dropped counts are exactly those of the lock, and the build has no way to skip them.
    const { filter } = inputs.forge;
    assert.ok(dockerfile.includes(`EXPECT_PACKAGE_RULES=${filter.packageRules} EXPECT_KEPT_RULES=${filter.keptRules} EXPECT_DROPPED_NO_LICENCE=${filter.droppedNoLicence} EXPECT_DROPPED_GPL=${filter.droppedGpl} `));
    assert.equal(filter.keptRules + filter.droppedNoLicence + filter.droppedGpl, filter.packageRules);
    assert.deepEqual([filter.packageRules, filter.keptRules, filter.droppedNoLicence, filter.droppedGpl], [5074, 4529, 417, 128]);
    assert.equal(filter.policy, FILTER_POLICY);
    assert.match(filter.decision, /^owner decision \(Daniel\), 2026-12-11:/);
    assert.deepEqual(inputs.forge.licenceCounts, { setLevelLicence: 2881, ruleLevelLicenceOnly: 1648, noLicenceStated: 0 });
    assert.match(dockerfile, /node rule-index\.mjs version \/stage\/security-monitor\/version\.json \/stage\/security-monitor\/rule-index\.json/);
    assert.match(dockerfile, /node rule-index\.mjs check \/stage\/security-monitor\/rule-index\.json unmatched\.ndjson \/stage\/security-monitor\/rules\.yarc filtered-rules\.yar\.dropped-names\.txt/);
    // Nothing of the unfiltered source or of the dropped-rule list is copied into the final stage.
    assert.doesNotMatch(dockerfile.split(/^FROM .*$/m).at(-1), /filtered-rules|yara-rules-core|dropped-names/);
    assert.match(dockerfile, /node rule-index\.mjs check \/stage\/security-monitor\/rule-index\.json unmatched\.ndjson/);
    assert.match(dockerfile, /grep -q '"identifier":"secmon_test_marker"'/);
    assert.match(dockerfile, /test -z "\$\(\/stage\/bin\/yr scan -C -o ndjson -e \/stage\/security-monitor\/rules\.yarc plain-file\.txt\)"/);
});

test('installed files are root-owned and read-only, the layout matches the lock, and no application source or other file enters', () => {
    assert.match(dockerfile, /install -m 0555 -o root -g root yr \/stage\/bin\/yr/);
    assert.match(dockerfile, /find \/stage -type d -exec chmod 0555 \{\} \+/);
    assert.match(dockerfile, /find \/stage\/security-monitor -type f -exec chmod 0444 \{\} \+/);
    assert.match(dockerfile, /chown -R root:root \/stage/);
    assert.match(dockerfile, /^COPY --from=build \/stage\/bin\/yr \/usr\/local\/bin\/yr$/m);
    assert.match(dockerfile, /^COPY --from=build \/stage\/security-monitor \/opt\/security-monitor$/m);
    assert.match(dockerfile, /^WORKDIR \/opt\/security-monitor-runtime$/m);
    assert.match(dockerfile, /^COPY --chown=0:0 --chmod=0444 sources\.lock\.json smoke-runtime\.mjs rule-index\.mjs \.\/$/m);
    assert.match(dockerfile, /chmod 0555 \/opt\/security-monitor \/opt\/security-monitor\/licenses \/opt\/security-monitor-runtime/);
    assert.equal(inputs.scanner, '/usr/local/bin/yr');
    assert.equal(inputs.installDirectory, '/opt/security-monitor');
    assert.deepEqual(inputs.installed, {
        compiledRules: '/opt/security-monitor/rules.yarc', ruleIndex: '/opt/security-monitor/rule-index.json',
        licenseDirectory: '/opt/security-monitor/licenses', version: '/opt/security-monitor/version.json',
    });
    for (const file of ['rules.yarc', 'rule-index.json', 'version.json', 'licenses']) assert.ok(dockerfile.includes(`/stage/security-monitor/${file}`) || dockerfile.includes('/stage/security-monitor/licenses'), file);
    assert.doesNotMatch(dockerfile, /git clone|Axiologic|sources\/|\/code\b|COPY \.|ADD /);
    assert.deepEqual(readdirSync(new URL('../images/security-monitor/', import.meta.url)).sort(),
        ['Dockerfile', 'rule-index.mjs', 'secmon-test-marker.yar', 'smoke-runtime.mjs', 'sources.lock.json', 'verify-publication.mjs']);
    assert.equal(Object.keys(inputs).sort().join(), ['baseImage', 'forge', 'image', 'installDirectory', 'installed', 'marker', 'nodeMajor', 'platforms', 'scanner', 'schema', 'yaraX'].join());
});

test('the test-only marker rule matches exactly the fixed string and nothing else', () => {
    const source = read('images/security-monitor/secmon-test-marker.yar');
    assert.equal(MARKER_STRING, 'SECMON_TEST_MARKER_5b1c0e7a9d2f4f3a8c612e4b7a9d0c13');
    assert.equal(inputs.marker.string, MARKER_STRING);
    assert.equal(inputs.marker.rule, MARKER_RULE);
    const rules = parseRules(source);
    assert.deepEqual(rules.map(rule => rule.name), ['secmon_test_marker']);
    assert.deepEqual(rules[0].tags, ['test_only']);
    assert.match(source, /\$marker = "SECMON_TEST_MARKER_5b1c0e7a9d2f4f3a8c612e4b7a9d0c13" ascii/);
    assert.match(source, /condition:\s+\$marker\s+\}/);
    assert.equal(source.split(MARKER_STRING).length - 1, 1);
});

test('smoke gate checks identity, isolation, scanner pin, read-only files, marker scan and rule index offline', () => {
    assert.match(smoke, /process\.getuid\(\), 1000/);
    assert.match(smoke, /process\.getgid\(\), 1000/);
    assert.match(smoke, /CapEff:\\s\*0000000000000000/);
    assert.match(smoke, /NoNewPrivs:\\s\*1/);
    assert.match(smoke, /assert\.deepEqual\(networkInterfaces, \['lo'\]/);
    assert.match(smoke, /assert\.equal\(sha256\(inputs\.scanner\), inputs\.yaraX\.assets\[arch\]\.binarySha256/);
    assert.match(smoke, /yara-x-cli \$\{inputs\.yaraX\.version\}/);
    assert.match(smoke, /fs\.mkdtempSync\(path\.join\(os\.tmpdir\(\), 'secmon-smoke-'\)\)/);
    assert.doesNotMatch(smoke, /['"`]\/root/, 'user 1000 cannot write /root outside Ploinky, so the gate never uses it');
    assert.match(smoke, /'-C', '-o', 'ndjson', '--print-namespace', '--print-meta', '--print-tags'/);
    assert.match(smoke, /assert\.equal\(miss\.stdout, ''/);
    assert.match(smoke, /verifyCompiledAgainstIndex\(index, unmatched\.stdout\)/);
    assert.match(smoke, /assert\.equal\(stat\.uid, 0/);
    assert.match(smoke, /fs\.accessSync\(target, fs\.constants\.W_OK\)/);
    assert.match(smoke, /assert\.equal\(missing\.status, 0\)/);
    assert.match(smoke, /assert\.equal\(broken\.status, 1\)/);
    assert.doesNotMatch(smoke, /fetch\(|https?:\/\/|node:http|node:net|node:dns/, 'the gate runs offline');
});

test('publication builds native architectures, proves them network-isolated, and moves no tag but the run-specific candidate', () => {
    assert.match(workflow, /^on:\n  workflow_dispatch:\n\npermissions:/m);
    assert.doesNotMatch(workflow, /\$\{\{\s*inputs\.|promote|workflow_dispatch:\s+inputs|schedule:|push:|pull_request/);
    assert.match(workflow, /IMAGE_NAME: assistos\/security-monitor/);
    assert.ok(workflow.includes(`BASE_IMAGE: ${inputs.baseImage}`));
    assert.match(workflow, /test "\$\(grep '\^FROM ' images\/security-monitor\/Dockerfile\)" = "FROM \$BASE_IMAGE AS build"\$'\\n'"FROM \$BASE_IMAGE"/);
    assert.match(workflow, /node --test tests\/security-monitor-image\.test\.mjs/);
    assert.match(workflow, /context: images\/security-monitor/);
    assert.match(workflow, /runner: ubuntu-24\.04-arm/);
    assert.match(workflow, /runner: ubuntu-24\.04\s/);
    assert.match(workflow, /platform: linux\/amd64/);
    assert.match(workflow, /platform: linux\/arm64/);
    assert.match(workflow, /push-by-digest=true/);
    assert.match(workflow, /provenance: false/);
    assert.match(workflow, /--network=none --cap-drop=ALL --security-opt=no-new-privileges/);
    assert.match(workflow, /--entrypoint node "\$image" \/opt\/security-monitor-runtime\/smoke-runtime\.mjs/);
    assert.match(workflow, /verify-publication\.mjs/);
    assert.match(workflow, /lockSha256: createHash\('sha256'\)\.update\(fs\.readFileSync\(`\$\{root\}\/sources\.lock\.json`\)\)/);
    assert.match(workflow, /candidate-\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}/);
    assert.match(workflow, /Refusing to overwrite existing staging tag/);
    assert.match(workflow, /cmp "\$evidence\/candidate-index\.json" "\$evidence\/registry-index\.json"/);
    assert.match(workflow, /password: \$\{\{ secrets\.DOCKERHUB_TOKEN \}\}/);
    assert.doesNotMatch(workflow, /Axiologic|SOURCE_REPO_TOKEN|setup-qemu-action|qemu|bizanso|deep-proof|:latest|:runtime\b/i);
    assert.equal([...workflow.matchAll(/secrets\.([A-Z_]+)/g)].every(match => match[1] === 'DOCKERHUB_TOKEN'), true);
    const uses = [...workflow.matchAll(/^\s*uses:\s*[^@\s]+@([^\s#]+)/gm)];
    assert.ok(uses.length >= 10);
    for (const match of uses) assert.match(match[1], /^[0-9a-f]{40}$/);
    // One registry write besides the per-architecture push by digest: the candidate index under its run-specific tag.
    assert.equal((workflow.match(/imagetools create/g) ?? []).length, 1);
    assert.match(workflow, /imagetools create --tag "\$staging" \\\n\s+"docker\.io\/\$\{IMAGE_NAME\}@\$\{AMD64_DIGEST\}" \\\n\s+"docker\.io\/\$\{IMAGE_NAME\}@\$\{ARM64_DIGEST\}"/);
    assert.doesNotMatch(workflow, /docker (?:push|tag)\b|--tag "docker\.io\/\$\{IMAGE_NAME\}:(?!candidate-)/);
});

test('rule index: licences are classified, counts are enforced, and a licence or rule the parser cannot account for stops the build', () => {
    const DRL = '# Detection Rule License (DRL) 1.1\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this rule set and associated documentation files (the "Rules"), to deal\nin the Rules without restriction.';
    const MIT = 'MIT License\n\nCopyright (c) 2022 A\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files.';
    assert.equal(classifyLicense(DRL).id, 'DRL-1.1');
    assert.equal(classifyLicense(MIT).id, 'MIT');
    assert.equal(classifyLicense('NO LICENSE SET').id, 'NONE');
    assert.equal(classifyLicense('BSD 2-Clause License\nRedistribution and use in source and binary forms, with or without modification, are permitted.\n1. x\n2. Redistributions in binary form must reproduce the above').id, 'BSD-2-Clause');
    assert.equal(classifyLicense('Redistribution and use in source and binary forms. 3. Neither the name of the holder').id, 'BSD-3-Clause');
    assert.equal(classifyLicense('GNU GENERAL PUBLIC LICENSE\n  Version 3, 29 June 2007').id, 'GPL-3.0');
    assert.equal(classifyLicense('Apache License\n  Version 2.0, January 2004').id, 'Apache-2.0');
    assert.throws(() => classifyLicense('Do whatever you like, but pay the author on Fridays.'), /Unrecognised source licence/);

    const header = (name, rules, licence) => `/*\n * YARA Rule Set\n * Repository Name: ${name}\n * Repository: https://example.invalid/${name}\n * Retrieval Date: 2026-12-06\n * Git Commit: ${'a'.repeat(40)}\n * Number of Rules: ${rules}\n * Skipped: 0 (age)\n *\n * \n * LICENSE\n * \n${licence.split('\n').map(line => ` * ${line}`).join('\n')}\n */\n`;
    const rule = (name, { author = 'Author', prefix = '', license = '' } = {}) => `${prefix}rule ${name} : FILE\n{\n\tmeta:\n\t\tauthor = "${author}"\n\t\tid = "i-${name}"\n\t\tlicense_url = "N/A"\n${license ? `\t\tlicense = "${license}"\n` : ''}\t\tsource_url = "https://example.invalid/${name}.yar"\n\n\tstrings:\n\t\t$a = "meta:"\n\n\tcondition:\n\t\t$a\n}\n`;
    const package_ = (count = 3) => `/*\n * YARA-Forge YARA Rule Package\n * Name: core \n * YARA-Forge Version: 0.9.1\n * Number of Rules: ${count}\n */\n\nimport "pe"\n\n`
        + header('One', 2, DRL) + rule('R_one') + rule('R_private', { prefix: 'private ' })
        + header('Two', 1, 'NO LICENSE SET') + rule('R_two', { author: 'Jane "J" \\ Doe', license: 'CC BY-SA 4.0' });
    const marker = read('images/security-monitor/secmon-test-marker.yar');

    const parsed = parseForgePackage(package_());
    assert.deepEqual(parsed.sets.map(set => [set.repositoryName, set.rules.length, set.license.id]), [['One', 2, 'DRL-1.1'], ['Two', 1, 'NONE']]);
    assert.deepEqual(parsed.sets[0].rules.map(item => item.modifiers), [[], ['private']]);
    const { index, licenseFiles } = buildIndex(package_(), marker, '20261206');
    assert.equal(index.ruleCount, 4);
    assert.deepEqual(index.rules.map(item => [item.namespace, item.name, item.license, item.private]), [
        [FORGE_NAMESPACE, 'R_one', 'DRL-1.1', false], [FORGE_NAMESPACE, 'R_private', 'DRL-1.1', true],
        [FORGE_NAMESPACE, 'R_two', 'NONE', false], [MARKER_NAMESPACE, MARKER_RULE, 'test-only', false]]);
    assert.equal(index.rules[2].author, 'Jane "J" \\ Doe');
    assert.equal(index.rules[2].licenseFile, null);
    assert.equal(index.rules[2].ruleLicense, 'CC BY-SA 4.0');
    assert.equal(index.rules[0].ruleLicense, null);
    assert.equal(index.rules[2].source, 'https://example.invalid/R_two.yar');
    assert.equal(index.rules[0].author, 'Author');
    assert.match(index.rules[0].licenseFile, /^licenses\/DRL-1\.1-[0-9a-f]{12}\.txt$/);
    assert.deepEqual([...licenseFiles.keys()], [index.rules[0].licenseFile]);
    assert.equal(index.sets[1].licenseFile, null);

    assert.throws(() => buildIndex(package_(4), marker, '20261206'), /Parsed rules differ from the package header count/);
    assert.throws(() => buildIndex(package_().replace('Number of Rules: 2', 'Number of Rules: 3'), marker, '20261206'), /Set counts differ|Rule count of One/);
    assert.throws(() => buildIndex(package_() + rule('R_one'), marker, '20261206'), /Parsed rules differ|Rule count|Duplicate/);
    assert.throws(() => buildIndex(package_().replace('NO LICENSE SET', 'Pay me on Fridays.'), marker, '20261206'), /Unrecognised source licence/);
    assert.throws(() => buildIndex(package_(), marker.replace(MARKER_STRING, 'SOMETHING_ELSE'), '20261206'));
    assert.throws(() => parseForgePackage('rule a { condition: true }'), /package header is missing/);

    // The compiled rules and the index must name the same rules; private rules are never reported by a scan.
    const reported = rules => `${JSON.stringify({ path: '/tmp/x', rules: rules.map(([namespace, identifier]) => ({ identifier, namespace })) })}\n`;
    const all = [[FORGE_NAMESPACE, 'R_one'], [FORGE_NAMESPACE, 'R_two'], [MARKER_NAMESPACE, MARKER_RULE]];
    assert.equal(verifyCompiledAgainstIndex(index, reported(all)), 3);
    assert.throws(() => verifyCompiledAgainstIndex(index, reported(all.slice(1))), /different rules/);
    assert.throws(() => verifyCompiledAgainstIndex(index, reported([...all, [FORGE_NAMESPACE, 'R_extra']])), /different rules/);
    assert.throws(() => verifyCompiledAgainstIndex(index, reported([...all, all[0]])), /twice/);
});

test('rule filter drops rules without an effective licence and GPL rules per rule, keeps rule-level licences and fails on a count mismatch', () => {
    const GPL = 'GNU GENERAL PUBLIC LICENSE\n  Version 3, 29 June 2007\n\nCopyright (C) 2007 Free Software Foundation';
    const DRL = '# Detection Rule License (DRL) 1.1\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this rule set.';
    const header = (name, rules, licence) => `/*\n * YARA Rule Set\n * Repository Name: ${name}\n * Repository: https://example.invalid/${name}\n * Retrieval Date: 2026-12-06\n * Git Commit: ${'b'.repeat(40)}\n * Number of Rules: ${rules}\n * Skipped: 0 (age)\n *\n * \n * LICENSE\n * \n${licence.split('\n').map(line => ` * ${line}`).join('\n')}\n */\n`;
    const rule = (name, license, prefix = '') => `${prefix}rule ${name} : FILE\n{\n\tmeta:\n\t\tauthor = "A"\n${license === undefined ? '' : `\t\tlicense = "${license}"\n`}\t\tsource_url = "https://example.invalid/${name}"\n\n\tstrings:\n\t\t$a = "x"\n\n\tcondition:\n\t\t$a\n}\n`;
    const source = `/*\n * YARA-Forge YARA Rule Package\n * Name: core \n * YARA-Forge Version: 0.9.1\n * Number of Rules: 9\n */\n\nimport "pe"\n\n`
        + header('Open', 3, DRL) + rule('O_one') + rule('O_gplrule', 'GPL-3.0-only') + rule('O_na', 'N/A')
        + header('Closed', 4, 'NO LICENSE SET') + rule('C_none') + rule('C_na', 'N/A') + rule('C_stated', 'Apache License 2.0') + rule('C_private', undefined, 'private ')
        + header('Copyleft', 2, GPL) + rule('G_one') + rule('G_two', 'MIT');
    const marker = read('images/security-monitor/secmon-test-marker.yar');
    const expected = { packageRules: 9, keptRules: 3, droppedNoLicence: 3, droppedGpl: 3 };
    const result = buildIndex(source.replace('Number of Rules: 9', 'Number of Rules: 9'), marker, '20261206', expected);
    const { index, licenseFiles, filteredSource, droppedNames } = result;
    // Kept: a DRL rule, a DRL rule whose own "N/A" says nothing, and the rule that states Apache 2.0 itself; plus the marker.
    assert.deepEqual(index.rules.map(item => item.name), ['O_one', 'O_na', 'C_stated', MARKER_RULE]);
    assert.deepEqual(index.rules.map(item => item.ruleLicense), [null, null, 'Apache License 2.0', 'test-only']);
    assert.deepEqual(droppedNames, ['C_na', 'C_none', 'C_private', 'G_one', 'G_two', 'O_gplrule']);
    assert.deepEqual(index.filter, { policy: FILTER_POLICY, decision: index.filter.decision, ...expected, droppedRulesSha256: index.filter.droppedRulesSha256 });
    assert.match(index.filter.droppedRulesSha256, /^[0-9a-f]{64}$/);
    assert.equal(index.ruleCount, 4);
    assert.equal(index.forge.keptRules, 3);
    assert.deepEqual(index.sets.map(set => [set.repositoryName, set.rules]), [['Open', 2], ['Closed', 1]]);
    // Dropped rules, their sets and the GPL text are absent from the index, the compiled source and the licence files.
    const everything = JSON.stringify(index) + [...licenseFiles].join('\n') + filteredSource;
    for (const name of droppedNames) assert.doesNotMatch(everything, new RegExp(`\\b${name}\\b`), name);
    assert.doesNotMatch(everything, /Copyleft|GNU GENERAL PUBLIC LICENSE|GPL-3\.0-only/);
    assert.deepEqual([...licenseFiles.keys()].map(file => file.replace(/-[0-9a-f]{12}\.txt$/, '')), ['licenses/DRL-1.1']);
    assert.deepEqual(parseRules(filteredSource).map(item => item.name), ['O_one', 'O_na', 'C_stated']);
    assert.match(filteredSource, /Repository Name: Open[^]*Repository Name: Closed/, 'the headers of sets that keep a rule stay');
    assert.equal(verifyDroppedAbsent(Buffer.from('compiled O_one C_stated bytes'), droppedNames), 6);
    assert.throws(() => verifyDroppedAbsent(Buffer.from('compiled O_one G_two bytes'), droppedNames), /Dropped rules are present/);
    assert.equal(verifyDroppedAbsent(Buffer.from('G_two_extended'), ['G_two']), 1, 'only a whole identifier counts');

    // A wrong expectation fails the build, whichever number is wrong.
    for (const key of Object.keys(expected)) {
        assert.throws(() => buildIndex(source, marker, '20261206', { ...expected, [key]: expected[key] + 1 }), /kept and dropped rule counts differ/, key);
    }
    // The decision function on its own: a GPL rule or a rule without an effective licence is never kept.
    const set = id => ({ license: { id } });
    const withMeta = meta => ({ meta });
    assert.deepEqual(ruleDecision(withMeta({}), set('GPL-3.0')), { keep: false, reason: 'gpl', stated: null });
    assert.equal(ruleDecision(withMeta({ license: ['MIT'] }), set('GPL-3.0')).keep, false);
    assert.equal(ruleDecision(withMeta({ license: ['GNU General Public License v2'] }), set('DRL-1.1')).keep, false);
    assert.equal(ruleDecision(withMeta({ license: ['LGPL-3.0'] }), set('MIT')).keep, false);
    assert.equal(ruleDecision(withMeta({}), set('NONE')).keep, false);
    for (const empty of ['', 'N/A', 'n/a', 'none', 'NO LICENSE SET', 'unknown']) assert.equal(ruleDecision(withMeta({ license: [empty] }), set('NONE')).keep, false, empty);
    assert.equal(ruleDecision(withMeta({ malpedia_license: ['CC BY-SA 4.0'] }), set('NONE')).keep, true);
    assert.equal(ruleDecision(withMeta({}), set('DRL-1.1')).keep, true);
    assert.equal(ruleDecision(withMeta({ license: ['CC BY 4.0'] }), set('DRL-1.1')).keep, true);
});

test('version record requires every pin as a hex digest', () => {
    const hex = char => char.repeat(64);
    const env = {
        BASE_IMAGE: inputs.baseImage, FORGE_MEMBER_SHA256: hex('9'), YARA_X_VERSION: '1.25.0', YARA_X_ASSET: 'a.tar.gz', YARA_X_ASSET_SHA256: hex('a'), YARA_X_BINARY_SHA256: hex('b'),
        YARA_X_LICENSE_SHA256: hex('c'), FORGE_TAG: '20261206', FORGE_ASSET: 'f.zip', FORGE_ASSET_SHA256: hex('d'),
        COMPILED_RULES_SHA256: hex('e'), RULE_INDEX_SHA256: hex('f'), RULE_COUNT: '4530',
    };
    const filter = { policy: FILTER_POLICY, decision: 'd', packageRules: 5074, keptRules: 4529, droppedNoLicence: 417, droppedGpl: 128, droppedRulesSha256: hex('7') };
    const index = { filter, ruleCount: 4530 };
    const record = versionRecord(env, index);
    assert.equal(record.yaraX.version, '1.25.0');
    assert.equal(record.forge.tag, '20261206');
    assert.equal(record.baseImage, inputs.baseImage);
    assert.equal(record.forge.memberSha256, hex('9'));
    assert.throws(() => versionRecord({ ...env, BASE_IMAGE: undefined }, index));
    assert.throws(() => versionRecord({ ...env, FORGE_MEMBER_SHA256: 'xyz' }, index));
    assert.equal(record.ruleCount, 4530);
    assert.deepEqual(record.ruleFilter, filter);
    assert.throws(() => versionRecord(env, { ...index, ruleCount: 5075 }));
    assert.throws(() => versionRecord(env, { ruleCount: 4530 }), /filter record/);
    assert.throws(() => versionRecord({ ...env, FORGE_ASSET_SHA256: 'abc' }, index));
    assert.throws(() => versionRecord({ ...env, FORGE_TAG: undefined }, index));
});

function proofFixture() {
    const root = mkdtempSync(join(tmpdir(), 'security-monitor-proof-'));
    const expected = { workflowSha: '1'.repeat(40), runId: '42', attempt: '1' };
    for (const [arch, digit] of [['amd64', 'a'], ['arm64', 'b']]) {
        const folder = join(root, `security-monitor-proof-${arch}`);
        mkdirSync(folder);
        const digest = `sha256:${digit.repeat(64)}`;
        writeFileSync(join(folder, 'digest.txt'), digest);
        writeFileSync(join(folder, 'source-evidence.json'), JSON.stringify({
            imageDigest: digest, architecture: arch, workflowSha: expected.workflowSha,
            workflowRunId: expected.runId, workflowAttempt: expected.attempt,
            baseImage: inputs.baseImage, lockSha256: lockHash,
        }));
        writeFileSync(join(folder, 'image-inspect.json'), JSON.stringify([{
            Architecture: arch, RepoDigests: [`assistos/security-monitor@${digest}`],
            Config: { User: '1000:1000', Labels: {
                'org.opencontainers.image.revision': expected.workflowSha,
                'org.opencontainers.image.source': 'https://github.com/AssistOS-AI/container-image-builds',
            } },
        }]));
        writeFileSync(join(folder, 'runtime.json'), JSON.stringify({
            schema: 'assistos.security-monitor-runtime-proof/v1', ok: true, architecture: arch === 'amd64' ? 'x64' : 'arm64',
            uid: 1000, gid: 1000, nodeMajor: inputs.nodeMajor, offline: true, capabilities: '0000000000000000', noNewPrivileges: true,
            networkInterfaces: ['lo'],
            scanner: { version: `yara-x-cli ${inputs.yaraX.version}`, binarySha256: inputs.yaraX.assets[arch].binarySha256 },
            compiledRulesSha256: digit.repeat(64), ruleIndexSha256: 'c'.repeat(64),
            filter: { policy: inputs.forge.filter.policy, decision: inputs.forge.filter.decision, packageRules: 5074, keptRules: 4529, droppedNoLicence: 417, droppedGpl: 128, droppedRulesSha256: 'd'.repeat(64) },
            rules: { reported: inputs.forge.filter.keptRules - 2, private: 3, forge: inputs.forge.filter.keptRules, markerMatched: true, plainMatched: false, ...inputs.forge.licenceCounts },
            licenseFiles: ['licenses/yara-x-BSD-3-Clause.txt'], readOnly: true,
            scanBehaviour: { missingTargetExit: 0, missingTargetOnStderr: true, notRulesExit: 1 },
        }));
    }
    return { root, expected };
}

test('assembly accepts only bound successful proofs from the same run, lock and rule index', () => {
    const { root, expected } = proofFixture();
    try {
        assert.deepEqual(verifyNativeProofs(root, expected), { amd64: `sha256:${'a'.repeat(64)}`, arm64: `sha256:${'b'.repeat(64)}` });
        for (const override of [{ runId: 'other' }, { attempt: '2' }, { workflowSha: '2'.repeat(40) }]) {
            assert.throws(() => verifyNativeProofs(root, { ...expected, ...override }));
        }
        const runtimePath = join(root, 'security-monitor-proof-arm64/runtime.json');
        const proof = JSON.parse(readFileSync(runtimePath));
        for (const patch of [{ ok: false }, { offline: false }, { readOnly: false }, { architecture: 'x64' }, { nodeMajor: inputs.nodeMajor + 1 },
            { capabilities: '00000000000000c0' }, { networkInterfaces: ['lo', 'eth0'] }, { uid: 0 },
            { scanner: { ...proof.scanner, version: 'yara-x-cli 1.24.0' } }, { scanner: { ...proof.scanner, binarySha256: 'f'.repeat(64) } },
            { rules: { ...proof.rules, markerMatched: false } }, { rules: { ...proof.rules, plainMatched: true } },
            { rules: { ...proof.rules, forge: 1 } }, { rules: { ...proof.rules, noLicenceStated: 1 } }, { filter: { ...proof.filter, droppedGpl: 0 } }, { filter: { ...proof.filter, keptRules: 5074 } }, { filter: { ...proof.filter, droppedRulesSha256: 'e'.repeat(64) } }, { rules: { ...proof.rules, reported: 1 } },
            { ruleIndexSha256: 'd'.repeat(64) }, { licenseFiles: [] },
            { scanBehaviour: { missingTargetExit: 1, missingTargetOnStderr: true, notRulesExit: 1 } }]) {
            writeFileSync(runtimePath, JSON.stringify({ ...proof, ...patch }));
            assert.throws(() => verifyNativeProofs(root, expected), undefined, JSON.stringify(patch));
        }
        writeFileSync(runtimePath, JSON.stringify(proof));
        const sourcePath = join(root, 'security-monitor-proof-arm64/source-evidence.json');
        const source = JSON.parse(readFileSync(sourcePath));
        for (const patch of [{ lockSha256: '0'.repeat(64) }, { baseImage: 'docker.io/assistos/ploinky-node:latest' }]) {
            writeFileSync(sourcePath, JSON.stringify({ ...source, ...patch }));
            assert.throws(() => verifyNativeProofs(root, expected));
        }
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('documentation registers the image and records the owner rule decision and the pending amd64 proof', () => {
    const readme = read('README.md');
    assert.match(readme, /\| `assistos\/security-monitor` \(a candidate index per run, addressed by digest\) \|[^\n]*`images\/security-monitor` \| `images\/security-monitor\/Dockerfile` \| `publish-security-monitor-image\.yml` \|/);
    assert.match(readme, /^## Security Monitor image$/m);
    assert.match(readme, /owner decision/);
    assert.match(readme, /NO LICENSE SET in the package comments[^\n]*417 dropped/);
    assert.match(readme, /no stable tag/);
    assert.match(readme, /1648 state a licence in their own rule meta and 417 state none/);
    assert.match(readme, /Core without those rules/);
    assert.match(readme, /4529 kept rules/);
    assert.doesNotMatch(readme, /Licence status \(an owner decision, pending\)/);
    assert.match(read('dependencies.md'), /4529 of its 5074 rules/);
    assert.match(read('docs/operations.html'), /without the rules that state no licence and without the GPL rules/);
    assert.match(read('docs/specs/DS002-publication-contract.md'), /drops, per rule, every rule without an effective licence and every GPL rule/);
    const dependencies = read('dependencies.md');
    assert.match(dependencies, /^## Security Monitor image$/m);
    assert.match(dependencies, /YARA-X 1\.25\.0/);
    assert.match(dependencies, /YARA Forge/);
    assert.match(read('docs/operations.html'), /<h2>Security Monitor image<\/h2>/);
    assert.match(read('docs/specs/DS002-publication-contract.md'), /Security Monitor image build context/);
});
