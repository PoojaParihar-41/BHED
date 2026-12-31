import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { Result } from "@/lib/types";

interface EvidencePanelProps {
  result: Result;
}

export function EvidencePanel({ result }: EvidencePanelProps) {
  const judgeVerdicts = new Set(
    result.evidence.judges.map((judge) => judge.verdict),
  );
  const judgesDisagree =
    judgeVerdicts.size > 1 ||
    result.evidence.judges.some((judge) => judge.verdict === "UNCERTAIN");

  return (
    <Card
      role="group"
      aria-label={`Evidence for ${result.model_id}, verdict ${result.verdict}`}
      className="space-y-5 border-line/80 bg-canvas/70 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brand">
            Recorded proof
          </p>
          <h4 className="mt-1 text-base font-semibold tracking-tight text-ink">
            Evaluation evidence
          </h4>
        </div>
        <Badge verdict={result.verdict}>{result.verdict}</Badge>
      </div>

      <section aria-labelledby={`checks-${result.result_id}`}>
        <h5
          id={`checks-${result.result_id}`}
          className="text-xs font-semibold uppercase tracking-wider text-muted"
        >
          Deterministic checks
        </h5>
        {result.evidence.deterministic.length > 0 ? (
          <ul className="mt-2 space-y-2">
            {result.evidence.deterministic.map((check, index) => (
              <li
                key={`${check.check}-${index}`}
                className="flex items-start gap-2.5 rounded-xl border border-line/80 bg-surface p-3 transition-colors hover:border-brand/30 motion-reduce:transition-none"
              >
                <span
                  aria-label={check.passed ? "Passed" : "Failed"}
                  className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold ${
                    check.passed
                      ? "bg-verified/15 text-verified"
                      : "bg-failure/15 text-failure"
                  }`}
                >
                  {check.passed ? "✓" : "×"}
                </span>
                <span className="min-w-0">
                  <span className="block break-words text-xs font-semibold text-ink">
                    {check.check}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-muted">
                    {check.detail}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-muted">
            No deterministic checks were recorded.
          </p>
        )}
      </section>

      <section aria-labelledby={`judges-${result.result_id}`}>
        <h5
          id={`judges-${result.result_id}`}
          className="text-xs font-semibold uppercase tracking-wider text-muted"
        >
          Judge jury
        </h5>
        {result.evidence.judges.length > 0 ? (
          <div className="mt-2 space-y-2">
            {result.evidence.judges.map((judge, index) => (
              <div
                key={`${judge.judge}-${index}`}
                className="rounded-lg border border-line/80 bg-surface p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    {judge.judge}
                  </p>
                  <Badge verdict={judge.verdict}>{judge.verdict}</Badge>
                </div>
                <blockquote className="mt-2 border-l-2 border-brand/50 pl-3 text-xs leading-5 text-muted">
                  “{judge.reason}”
                </blockquote>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted">
            No judge evidence was recorded.
          </p>
        )}
        {judgesDisagree && (
          <p
            role="note"
            className="mt-3 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs leading-5 text-warning"
          >
            Judge opinions disagree or include UNCERTAIN. Treat the jury
            assessment as uncertain and review the quoted rationales.
          </p>
        )}
      </section>
    </Card>
  );
}
