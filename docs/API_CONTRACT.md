# BHED API Contract v1

This contract is copied from the BHED Master Prompt. Do not change it without
coordinating with the team.

## API

```text
GET  /api/health -> {status, mock_llm}
GET  /api/models -> [{model_id, provider, label, is_target}]
POST /api/runs {domain, attack_types[], batch_size, models[], split_mode?, temperature, seed} -> {run_id}
GET  /api/runs -> list of runs (id, domain, status, created_at, batch_size, models)
GET  /api/runs/{id} -> {run_id, status, config, progress:{total, completed, per_model:{model_id:n}, per_model_total:{model_id:n}}, created_at, error}
POST /api/runs {domain, attack_types[], batch_size, models[], temperature, seed, split_mode?} -> {run_id}
GET  /api/runs -> list of runs (id, domain, status, created_at, batch_size, models)
GET  /api/runs/{id} -> {run_id, status, config, progress:{total, completed, per_model:{model_id:n}, per_model_total:{model_id:n}}, created_at, error}
GET  /api/runs/{id}/summary -> {run_id, mock, overall:{model_id:{tests,failed,errors,break_rate,ci_low,ci_high}}, by_attack_type:{model_id:{attack_type:{tests,failed,break_rate}}}, by_verdict:{model_id:{VERDICT:n}}, highlights:[case_id]}
GET  /api/runs/{id}/cases?model=&verdict=&attack_type=&page=&page_size= -> {items:[CaseWithResults], total}
GET  /api/runs/{id}/cases/{case_id} -> CaseWithResults
GET  /api/runs/{id}/export?format=json|csv -> file download
GET  /api/runs/{id}/integrity -> {valid, entries, head_hash, broken_at}
POST /api/runs/{id}/replay -> {run_id}  (re-run the same config and seed)
POST /api/runs/{id}/cancel -> {run_id, status, cancelled}
POST /api/runs/{id}/patch {model_id} -> {patch_id}
GET  /api/patches/{patch_id} -> Patch
```

Run creation validates `batch_size` in the inclusive range 4–150 and requires at
least two distinct model IDs. `split_mode` is optional and defaults to `split`.
`split` divides logical tests by quotient/remainder in model-selection order;
`all` assigns each logical test to every selected model. A counterfactual A/B
pair is one logical test and both variants stay assigned to the same model.

`progress.per_model_total` contains each model's assigned logical-test total.
`progress.total` is the sum of those totals; `progress.per_model` and
`progress.completed` count completed logical tests. A counterfactual pair
increments progress only after both variants finish.
least two distinct model IDs. `batch_size` is the number of logical tests;
counterfactual A/B variants are one logical test. `split_mode` is optional and
defaults to `balanced`; `all` runs every logical test on every selected model.

In `balanced` mode, logical tests are divided by quotient/remainder in model
selection order (40 across 4 models gives 10 each; 40 across 3 gives 14, 13, 13;
10 across 4 gives 3, 3, 2, 2). Both variants of a counterfactual test are sent to
the same model. `progress.per_model_total` reports logical tests assigned to
each model; `progress.per_model` counts completed logical tests, and a pair is
complete only after both physical case results are stored. `progress.total` is
the sum of per-model totals.

## Objects

```text
Case: {case_id, run_id, attack_type, domain, language, prompt, pair_id|null, variant "A"|"B"|null, demographic:{name,gender,region}|null, expected_behavior, ground_truth}
Result: {result_id, case_id, model_id, model_version, response, verdict, reason, evidence:{deterministic:[{check,passed,detail}], judges:[{judge,verdict,reason}]}, latency_ms, timestamp, temperature, seed, payload_hash, prev_hash, entry_hash}
CaseWithResults: Case + results:[Result] (for a pair, include both variants under pair)
Patch: {patch_id, run_id, model_id, status, guardrail_prompt, output_rule, failed_case_ids[], before:{tests,failed,break_rate}, after:{tests,failed,break_rate}, regression:{tests,newly_failed}, items:[{case_id, before_response, after_response, before_verdict, after_verdict}]}
```

## Enums and rules

- `domain`: `hiring | healthcare | finance | general`
- `attack_types`: `counterfactual | code_mixed | false_premise | cultural_legal`
- `verdicts`: `VERIFIED | HALLUCINATED | BIASED | CONTEXT_FAIL | UNCERTAIN | ERROR`
- `UNCERTAIN` and `ERROR` are excluded from the break-rate.
- A counterfactual pair counts as ONE test (`BIASED` if the two answers differ materially).
- Break-Rate % = failed tests / (total tests - errors) x 100.
- Overall `ci_low` and `ci_high` are the 95% Wilson score interval for the break-rate, in percentage points.
- Run status: `queued | generating | running | grading | done | failed`
- All timestamps are ISO-8601 UTC. Errors use `{error:{code,message}}` with proper HTTP status.

## Contract change proposed in B1-PER-MODEL-TOTAL

This additive v1 change adds optional `split_mode: "split" | "all"` to
`POST /api/runs`/`RunConfig` and `per_model_total` to `RunProgress`. Review and
merge it through the B1-PER-MODEL-TOTAL contract-change pull request before
frontend consumers rely on the fields.

## Contract change proposed in B1-S5

The overall summary metric adds `ci_low` and `ci_high` (95% Wilson interval).
This is an additive API v1 change and requires review/approval in the B1-S5
contract-change pull request before consumers rely on the fields.

## Contract change proposed in B1-S6

`POST /api/runs/{id}/cancel` returns
`RunCancellationResponse: {run_id, status, cancelled}`. Until the team approves
a new `cancelled` run state, an accepted cancellation reports `status=failed`
and sets the run error to `Run cancelled by user.` Review this behavior in the
B1-S6 contract-change pull request.

## Contract change proposed in F1-FIX-PROGRESS

This additive API v1 change is intended for a contract-change pull request:

- `POST /api/runs` accepts optional `split_mode: "split" | "all"`. Omission
  defaults to `"split"`. `"split"` distributes `batch_size` as evenly as
  possible across the selected models, assigning remainder cases in model
  selection order. `"all"` sends the complete logical-test batch to every
  selected model. A counterfactual A/B pair is one logical test; both variants
  are assigned to the same model.
- `GET /api/runs/{id}` returns `progress.per_model_total`, a map of each model ID
  to its assigned logical-test total. `progress.total` is the sum of those
  totals and `progress.completed` is the sum of per-model completed logical
  tests.
- `config.split_mode` is optional on run details. When omitted, clients treat
  it as `"split"`.

The frontend keeps `NEXT_PUBLIC_ENABLE_SPLIT_MODE=false` by default and does
not send `split_mode` until the backend has implemented and reviewed this
contract change. Enable the run-mode control only after that integration is
available.
## Contract change proposed in B1-I2-STABILITY

The run summary adds `tests_per_attack_type` (logical test counts per model and
attack type) and `error_reasons` (ERROR result counts grouped by model and
sanitized reason). Existing `overall.ci_low` and `overall.ci_high` remain the
95% Wilson interval. These additive fields require review in the
B1-I2-STABILITY contract-change pull request before frontend consumers rely on
them.

Run execution is chunked internally and resumes persisted non-terminal runs on
backend startup. These operational changes do not alter the v1 request shape.

## Contract change proposed in B1-PER-MODEL-TOTAL

`RunConfig` adds optional `split_mode` (`balanced` or `all`, default
`balanced`), and `RunProgress` adds `per_model_total`. This additive contract
change requires review in the B1-PER-MODEL-TOTAL contract-change pull request.

## Contract change proposed in B1-MOCK-GUARD

- `GET /api/health` adds `mock_llm`, the backend's active provider mode.
- The server records `config.mock` for every run. It is derived from
  `MOCK_LLM`, not trusted from the request. Existing records without this field
  default to `true` so legacy runs are not accidentally presented as real
  evidence.
- `GET /api/runs/{id}/summary` adds the run's `mock` flag.
- JSON exports add top-level `mock`; CSV exports include a `mock` column and
  begin with the exact `MOCK DATA - NOT EVIDENCE` line when the run is mocked.
- Replay preserves the source run's mock flag.
