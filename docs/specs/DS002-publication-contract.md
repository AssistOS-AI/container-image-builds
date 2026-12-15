---
title: DS002-publication-contract
summary: Defines immutable source selection, proof ownership, and promotion boundaries.
---

## Introduction

Each publishing workflow owns its accepted inputs and evidence.

## Core Content

A workflow must validate its declared source and image identities before the dependent operation. Exact-SHA and digest requirements are workflow-specific and must not be weakened by a generic example. Ploinky Box resolves its library commits once per publication and supplies those commits to every native build.

A proof or receipt establishes only the checks its verifier actually performs. Acceptance receipts must be retained with their referenced test reports, preflights, and postflights. A Ploinky Box receipt binds its six gates to Box generations observed in that preflight evidence and its revisions to a frozen, hash-pinned source inventory that the preflights repeat, so neither a generation nor a revision is an operator-typed value. Moving stable tags and changing consumer manifests remain separate authorized operations. Secrets must be supplied through the declared credential channels and must not appear in documentation or proof files.

The Bizanso runtime build context must contain only public runtime definitions, a locked npm dependency tree, and the pinned public model selection. No private application checkout, account data, or workspace credential enters the image. Each native digest must pass the network-isolated runtime gate before assembly. Saved proof must bind architecture, image digest, workflow SHA, run and attempt, base digest, package-lock hash, and model revision. The stable tag moves only through explicit promotion. Private application source is mounted read-only by the consumer outside the runtime's dependency and model directories.

The Security Firewall publisher must use `images/security-firewall-agent/Dockerfile` from the workflow revision for the single candidate build. The build context must be `securityFirewallAgent/` from the exact AssistOSExplorer commit selected by `source_commit`. The published image must identify the Explorer revision and the image definitions revision. Both exact child digests must pass offline checks on native runners before optional promotion of the same index digest; record the previous runtime index and verify the resulting tag.

The Deep Proof runtime build context must contain only the public Dockerfile, gate helper and source lock; no private application checkout or revision enters the image. Each native digest must pass the network-isolated runtime gate before assembly, and saved proof must bind architecture, image digest, workflow SHA, run and attempt, base digest, and lock hash. The `latest` and `runtime` tags move only through explicit promotion from `main`, by one command that is not atomic, and only to the proven candidate digest; the previous digests are recorded first.

The Security Monitor image build context must contain only the public Dockerfile, the rule-index and gate helpers, the test-only rule and the source lock; the scanner archive, the rule package and the scanner licence are fetched during the build, verified against the SHA-256 pinned in the Dockerfile and the lock, and never at run time. The rules must compile in one command that cannot skip a rule, and the build must fail unless the rule index and the compiled rules name the same rules and no dropped rule is present in them. Each native digest must pass the network-isolated runtime gate before assembly, and saved proof must bind architecture, image digest, workflow SHA, run and attempt, base digest, lock hash, the scanner binary digest and one rule index across both architectures. The workflow has no promotion input: it writes only the per-architecture digests and the run-specific candidate tag, and the consumer adopts the proven digest in a separate change. The build drops, per rule, every rule without an effective licence and every GPL rule (the owner's decision of 2026-12-11), compiles only the filtered source, fails unless the kept and dropped counts are exactly the locked ones, and ships neither a dropped rule, nor its set's index entry, nor a GPL licence text; the version file records the filter.
