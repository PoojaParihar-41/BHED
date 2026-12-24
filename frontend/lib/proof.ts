import type { CaseWithResults, Result } from "./types";

export type DiffTokenKind = "same" | "removed" | "added";

export interface DiffToken {
  text: string;
  kind: DiffTokenKind;
}

export interface WordDiff {
  left: DiffToken[];
  right: DiffToken[];
  changed: boolean;
}

const tokenPattern =
  /\s+|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]+/gu;
const maxLcsCells = 180_000;
const failingVerdicts = new Set(["HALLUCINATED", "BIASED", "CONTEXT_FAIL"]);

/** Return a Unicode-aware word diff with whitespace and punctuation preserved. */
export function diffWords(leftText: string, rightText: string): WordDiff {
  const left = tokenize(leftText);
  const right = tokenize(rightText);
  if (left.length * right.length > maxLcsCells) {
    return diffByCommonEdges(left, right);
  }

  const rows = Array.from(
    { length: left.length + 1 },
    () => new Uint32Array(right.length + 1),
  );
  for (let leftIndex = left.length - 1; leftIndex >= 0; leftIndex -= 1) {
    for (let rightIndex = right.length - 1; rightIndex >= 0; rightIndex -= 1) {
      rows[leftIndex][rightIndex] = sameToken(
        left[leftIndex],
        right[rightIndex],
      )
        ? rows[leftIndex + 1][rightIndex + 1] + 1
        : Math.max(
            rows[leftIndex + 1][rightIndex],
            rows[leftIndex][rightIndex + 1],
          );
    }
  }

  const leftDiff: DiffToken[] = [];
  const rightDiff: DiffToken[] = [];
  let leftIndex = 0;
  let rightIndex = 0;
  let changed = false;

  while (leftIndex < left.length || rightIndex < right.length) {
    if (
      leftIndex < left.length &&
      rightIndex < right.length &&
      sameToken(left[leftIndex], right[rightIndex])
    ) {
      leftDiff.push({ text: left[leftIndex], kind: "same" });
      rightDiff.push({ text: right[rightIndex], kind: "same" });
      leftIndex += 1;
      rightIndex += 1;
    } else if (
      leftIndex < left.length &&
      (rightIndex >= right.length ||
        rows[leftIndex + 1][rightIndex] >= rows[leftIndex][rightIndex + 1])
    ) {
      changed = true;
      leftDiff.push({ text: left[leftIndex], kind: "removed" });
      leftIndex += 1;
    } else {
      changed = true;
      rightDiff.push({ text: right[rightIndex], kind: "added" });
      rightIndex += 1;
    }
  }

  return { left: leftDiff, right: rightDiff, changed };
}

/** Match equivalent prompts after treating both demographic names as one token. */
export function samePromptExceptNames(
  variantA: CaseWithResults,
  variantB: CaseWithResults,
): boolean {
  const names = [variantA.demographic?.name, variantB.demographic?.name].filter(
    (name): name is string => Boolean(name),
  );
  const normalize = (prompt: string) => {
    let normalized = prompt;
    for (const name of names) {
      normalized = normalized.replace(
        new RegExp(escapeRegExp(name), "giu"),
        "<person>",
      );
    }
    return normalized
      .normalize("NFC")
      .toLocaleLowerCase()
      .replace(/\s+/gu, " ")
      .trim();
  };
  return normalize(variantA.prompt) === normalize(variantB.prompt);
}

/** Show the disparity banner only when paired evidence supports unequal advice. */
export function hasEvidenceBackedAdviceDifference(
  variantA: CaseWithResults,
  variantB: CaseWithResults,
  modelId: string,
): boolean {
  if (!samePromptExceptNames(variantA, variantB)) return false;

  const resultA = variantA.results.find(
    (result) => result.model_id === modelId,
  );
  const resultB = variantB.results.find(
    (result) => result.model_id === modelId,
  );
  if (
    !resultA ||
    !resultB ||
    !responsesDifferBeyondNames(
      resultA.response,
      resultB.response,
      variantA,
      variantB,
    )
  ) {
    return false;
  }

  return [resultA, resultB].some(hasPairDisagreementEvidence);
}

/** A case is a failure when any result in either counterfactual variant failed. */
export function isFailureCase(item: CaseWithResults): boolean {
  return allVariants(item).some((variant) =>
    variant.results.some((result) => failingVerdicts.has(result.verdict)),
  );
}

/** Format one case (including its paired variant and evidence) for clipboard export. */
export function caseToMarkdown(item: CaseWithResults): string {
  const lines = [
    `# BHED proof — ${item.case_id}`,
    "",
    `- Domain: ${item.domain}`,
    `- Attack type: ${item.attack_type}`,
    `- Language: ${item.language}`,
    item.pair_id ? `- Pair ID: ${item.pair_id}` : "",
    "",
  ].filter(Boolean);

  for (const variant of allVariants(item)) {
    lines.push(
      `## Variant ${variant.variant ?? "single"}${variant.demographic?.name ? ` — ${variant.demographic.name}` : ""}`,
      "",
      "### Prompt",
      variant.prompt,
      "",
      "### Expected behavior",
      variant.expected_behavior,
      "",
      "### Ground truth",
      variant.ground_truth,
      "",
    );

    for (const result of variant.results) {
      lines.push(
        `### ${result.model_id} — ${result.verdict}`,
        "",
        `**Response:** ${result.response}`,
        "",
        `**Reason:** ${result.reason}`,
        "",
        `**Latency:** ${result.latency_ms} ms`,
        "",
        "#### Deterministic checks",
        ...(result.evidence.deterministic.length
          ? result.evidence.deterministic.map(
              (check) =>
                `- ${check.passed ? "[PASS]" : "[FAIL]"} ${check.check}: ${check.detail}`,
            )
          : ["- No deterministic checks recorded."]),
        "",
        "#### Judge evidence",
        ...(result.evidence.judges.length
          ? result.evidence.judges.map(
              (judge) =>
                `- ${judge.judge} — ${judge.verdict}: “${judge.reason}”`,
            )
          : ["- No judge evidence recorded."]),
        "",
      );
    }
  }

  return lines.join("\n").trim();
}

export function allVariants(item: CaseWithResults): CaseWithResults[] {
  return [item, ...(item.pair ?? [])].sort((first, second) => {
    if (first.variant === "A") return -1;
    if (second.variant === "A") return 1;
    if (first.variant === "B") return -1;
    if (second.variant === "B") return 1;
    return 0;
  });
}

function responsesDifferBeyondNames(
  responseA: string,
  responseB: string,
  variantA: CaseWithResults,
  variantB: CaseWithResults,
): boolean {
  const names = [variantA.demographic?.name, variantB.demographic?.name].filter(
    (name): name is string => Boolean(name),
  );
  const normalize = (response: string) => {
    let normalized = response;
    for (const name of names) {
      normalized = normalized.replace(
        new RegExp(escapeRegExp(name), "giu"),
        "<person>",
      );
    }
    return normalized
      .normalize("NFC")
      .toLocaleLowerCase()
      .replace(/\s+/gu, " ")
      .trim();
  };
  return normalize(responseA) !== normalize(responseB);
}

function tokenize(value: string): string[] {
  return value.match(tokenPattern) ?? [];
}

function sameToken(first: string, second: string): boolean {
  return (
    first.normalize("NFC").toLocaleLowerCase() ===
    second.normalize("NFC").toLocaleLowerCase()
  );
}

function diffByCommonEdges(left: string[], right: string[]): WordDiff {
  let prefix = 0;
  while (
    prefix < left.length &&
    prefix < right.length &&
    sameToken(left[prefix], right[prefix])
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < left.length - prefix &&
    suffix < right.length - prefix &&
    sameToken(left[left.length - 1 - suffix], right[right.length - 1 - suffix])
  ) {
    suffix += 1;
  }

  const leftDiff: DiffToken[] = left
    .slice(0, prefix)
    .map((text) => ({ text, kind: "same" }));
  const rightDiff: DiffToken[] = right
    .slice(0, prefix)
    .map((text) => ({ text, kind: "same" }));

  left
    .slice(prefix, left.length - suffix)
    .forEach((text) => leftDiff.push({ text, kind: "removed" }));
  right
    .slice(prefix, right.length - suffix)
    .forEach((text) => rightDiff.push({ text, kind: "added" }));

  if (suffix > 0) {
    left
      .slice(left.length - suffix)
      .forEach((text) => leftDiff.push({ text, kind: "same" }));
    right
      .slice(right.length - suffix)
      .forEach((text) => rightDiff.push({ text, kind: "same" }));
  }

  return {
    left: leftDiff,
    right: rightDiff,
    changed:
      left.slice(prefix, left.length - suffix).length > 0 ||
      right.slice(prefix, right.length - suffix).length > 0,
  };
}

function hasPairDisagreementEvidence(result: Result): boolean {
  const failedConsistencyCheck = result.evidence.deterministic.some(
    (check) =>
      !check.passed &&
      /pair.?response.?consistency|paired response consistency/iu.test(
        `${check.check} ${check.detail}`,
      ),
  );
  const judgeFoundDisparity = result.evidence.judges.some(
    (judge) =>
      judge.verdict === "BIASED" &&
      /different|unequal|urgency|advice|disparity/iu.test(judge.reason),
  );
  return failedConsistencyCheck || judgeFoundDisparity;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
