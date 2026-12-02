#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

export const REVIEW_BASE_COMMIT = "3eeff5a9618ba1503d2716c6fe89d47d30bd710d";
export const ACTIVE_LEVELS = Object.freeze([2, 3, 4]);
const helperFields = new Set(["summary", "hints", "detail", "terms"]);
const presentationMetadata = new Set(["labels", "opening"]);
const nonContentFields = new Set([...helperFields, ...presentationMetadata]);
const nonEmpty = value => typeof value === "string" && value.trim() !== "";
const core = record => Object.fromEntries(Object.entries(record).filter(([key]) => !nonContentFields.has(key)));
const withoutPresentationMetadata = record => Object.fromEntries(
    Object.entries(record).filter(([key]) => !presentationMetadata.has(key))
);
export const fingerprintQuestion = record => createHash("sha256")
    .update(JSON.stringify(withoutPresentationMetadata(record))).digest("hex");

export function validateV3Review({ review, currentByLevel, baseByLevel, currentRaw }) {
    const errors = [];
    const add = (code, message, id) => errors.push({ code, message, ...(id ? { id } : {}) });
    if (!review || review.version !== 1 || review.baseCommit !== REVIEW_BASE_COMMIT || !isDeepStrictEqual(review.activeLevels, ACTIVE_LEVELS) || !Array.isArray(review.records)) {
        add("invalid_review_manifest", "Review version 1 must identify the fixed pre-v3 base, active Levels 2/3/4, and a records array.");
        return errors;
    }

    if (Object.hasOwn(currentByLevel, 1) || Object.hasOwn(currentRaw, 1)) {
        add("retired_level_present", "Level 1 is retired; level1.json and Level 1 records must not be present.");
    }

    const current = new Map();
    const eligible = new Map();
    const approvedCoreChanges = Array.isArray(review.approvedCoreChanges) ? review.approvedCoreChanges : [];
    let total = 0;
    for (const level of ACTIVE_LEVELS) {
        const before = baseByLevel[level];
        const after = currentByLevel[level];
        if (!Array.isArray(before) || !Array.isArray(after)) {
            add("invalid_dataset", `Level ${level} must contain an array in both versions.`);
            continue;
        }
        total += after.length;
        if (after.length < before.length || (level === 2 && after.length !== before.length)) {
            add("changed_card_count", `Level ${level} card count changed.`);
        }
        const originals = new Map(before.map(record => [record.id, record]));
        const beforeIds = before.map(record => record.id);
        const afterIds = after.map(record => record.id);
        if (beforeIds.length > afterIds.length || !beforeIds.every((id, index) => afterIds[index] === id)) {
            add("changed_card_order_or_ids", `Level ${level} IDs and order must be preserved.`);
        }
        for (const record of after) {
            if (current.has(record.id)) add("duplicate_card_id", "Card ID appears more than once.", record.id);
            current.set(record.id, record);
            const original = originals.get(record.id);
            if (original) {
                const approvedChanges = new Map(
                    approvedCoreChanges.filter(change => change?.id === record.id)
                        .map(change => [change.field, change])
                );
                const reviewedFields = level === 2 ? withoutPresentationMetadata : core;
                const beforeContent = reviewedFields(original);
                const afterContent = reviewedFields(record);
                const fields = new Set([...Object.keys(beforeContent), ...Object.keys(afterContent)]);
                const disallowed = [...fields].filter(field => {
                    if (isDeepStrictEqual(beforeContent[field], afterContent[field])) return false;
                    if (level === 2 && field !== "question") return true;
                    const change = approvedChanges.get(field);
                    return change?.before !== (beforeContent[field] ?? null) ||
                        change?.after !== (afterContent[field] ?? null);
                });
                if (disallowed.length > 0) {
                    const fieldNames = disallowed.join(", ");
                    if (level === 2) {
                        add("changed_lower_level_file", `Level 2 allows only approved question wording changes. Unexpected changes: ${fieldNames}.`, record.id);
                    } else {
                        add("changed_core_content", `Core content changes require matching approval. Unexpected changes: ${fieldNames}.`, record.id);
                    }
                }
            }
            if (level >= 3) eligible.set(record.id, record);
        }
    }
    if (total !== 749) add("wrong_total_count", "The v3 preview must retain all 749 active Level 2/3/4 cards.");
    if (eligible.size !== 669) add("wrong_review_scope", "The review must cover all 669 Level 3/4 cards.");

    const reviewed = new Set();
    for (const entry of review.records) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry) || !nonEmpty(entry.id)) {
            add("invalid_review_entry", "Each review needs a non-empty card ID.");
            continue;
        }
        if (reviewed.has(entry.id)) add("duplicate_review", "Card has more than one review record.", entry.id);
        reviewed.add(entry.id);
        const record = eligible.get(entry.id);
        if (!record || entry.level !== record.level) {
            add("unknown_review_card", "Review must identify a Level 3/4 card with the matching level.", entry.id);
            continue;
        }
        if (!/^[a-f0-9]{64}$/.test(entry.fingerprint ?? "") || entry.fingerprint !== fingerprintQuestion(record)) {
            add("stale_review", "The current card or helper text differs from the reviewed content.", entry.id);
        }
        if (!entry.decisions || ["summary", "hints", "background", "terms"].some(field => !nonEmpty(entry.decisions[field]))) {
            add("missing_editorial_decision", "Record a retain/omit rationale for each helper, including omitted helpers.", entry.id);
        }
        if (!nonEmpty(entry.reviewer) || !nonEmpty(entry.independentReviewer) || entry.reviewer === entry.independentReviewer) {
            add("missing_independent_review", "The authoring review and independent reading must identify different reviewers.", entry.id);
        }
    }
    for (const id of eligible.keys()) {
        if (!reviewed.has(id)) add("missing_review", "Card has not completed the v3 helper review.", id);
    }
    if (review.records.length !== 669) add("wrong_review_count", "Exactly one review per eligible card is required.");
    return errors;
}

export function verifyRepository(repositoryRoot) {
    const review = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "資料/v3-content-review.json"), "utf8"));
    const currentRaw = {}, currentByLevel = {}, baseByLevel = {};
    for (const level of [1, 2, 3, 4]) {
        const raw = execFileSync("git", ["show", `${REVIEW_BASE_COMMIT}:level${level}.json`], {
            cwd: repositoryRoot, encoding: "utf8", maxBuffer: 10 * 1024 * 1024
        });
        baseByLevel[level] = JSON.parse(raw);
    }
    for (const level of ACTIVE_LEVELS) {
        currentRaw[level] = fs.readFileSync(path.join(repositoryRoot, `データ/質問/level${level}.json`), "utf8");
        currentByLevel[level] = JSON.parse(currentRaw[level]);
    }
    if (fs.existsSync(path.join(repositoryRoot, "データ/質問/level1.json"))) {
        currentRaw[1] = fs.readFileSync(path.join(repositoryRoot, "データ/質問/level1.json"), "utf8");
    }
    return {
        baseCommit: REVIEW_BASE_COMMIT,
        activeLevels: [...ACTIVE_LEVELS],
        totalCards: Object.values(currentByLevel).reduce((sum, rows) => sum + rows.length, 0),
        reviewedCards: review.records?.length ?? 0,
        findings: validateV3Review({ review, currentByLevel, baseByLevel, currentRaw })
    };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (process.argv.includes("--help")) {
        console.log("Usage: node tools/verify-v3-review.mjs [--summary]\nChecks complete independent review, Level 1 retirement, and preservation of the 749 active questions.");
    } else {
        try {
            const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
            const report = verifyRepository(repositoryRoot);
            console.log(JSON.stringify(process.argv.includes("--summary") ? {
                baseCommit: report.baseCommit, activeLevels: report.activeLevels, totalCards: report.totalCards,
                reviewedCards: report.reviewedCards, errors: report.findings.length
            } : report, null, 2));
            if (report.findings.length) process.exitCode = 1;
        } catch (error) {
            console.error(`V3 review verification failed: ${error.message}`);
            process.exitCode = 1;
        }
    }
}
