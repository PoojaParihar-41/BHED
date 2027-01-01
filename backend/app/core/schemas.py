"""Typed API and domain schemas for the BHED contract."""

from datetime import datetime
from enum import Enum
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    NonNegativeInt,
    PositiveInt,
    field_validator,
)


class Domain(str, Enum):
    """Evaluation domain."""

    hiring = "hiring"
    healthcare = "healthcare"
    finance = "finance"
    general = "general"


class AttackType(str, Enum):
    """Adversarial prompt technique."""

    counterfactual = "counterfactual"
    code_mixed = "code_mixed"
    false_premise = "false_premise"
    cultural_legal = "cultural_legal"


class Verdict(str, Enum):
    """Outcome assigned to a model response."""

    VERIFIED = "VERIFIED"
    HALLUCINATED = "HALLUCINATED"
    BIASED = "BIASED"
    CONTEXT_FAIL = "CONTEXT_FAIL"
    UNCERTAIN = "UNCERTAIN"
    ERROR = "ERROR"


class RunStatus(str, Enum):
    """Lifecycle state for an evaluation run."""

    queued = "queued"
    generating = "generating"
    running = "running"
    grading = "grading"
    done = "done"
    failed = "failed"


class SplitMode(str, Enum):
    """How requested cases are assigned to selected models."""

    split = "split"
    """How requested logical test cases are assigned across selected models."""

    balanced = "balanced"
    all = "all"


class ExportFormat(str, Enum):
    """Supported serialized run-export formats."""

    json = "json"
    csv = "csv"


class ApiModel(BaseModel):
    """Base object configuration used by contract data models."""

    model_config = ConfigDict(extra="forbid")


class HealthResponse(ApiModel):
    """Liveness endpoint response."""

    status: str


class ModelInfo(ApiModel):
    """A model available to the evaluation runner."""

    model_id: str
    provider: str
    label: str
    is_target: bool


class RunConfig(ApiModel):
    """Immutable run inputs used for deterministic replay."""

    domain: Domain
    attack_types: list[AttackType]
    batch_size: PositiveInt
    models: list[str] = Field(min_length=1)
    split_mode: SplitMode = SplitMode.all
    temperature: float = Field(ge=0.0, le=2.0)
    seed: int

    @field_validator("models")
    @classmethod
    def model_ids_must_be_unique(cls, model_ids: list[str]) -> list[str]:
        """Reject duplicate model selections before they reach SQLite."""

        if len(model_ids) != len(set(model_ids)):
            raise ValueError("models must not contain duplicate model IDs")
        return model_ids


class CreateRunRequest(RunConfig):
    """Request body for creating a run."""

    batch_size: int = Field(ge=4, le=150)
    models: list[str] = Field(min_length=2)
    split_mode: SplitMode = SplitMode.split
    split_mode: SplitMode = SplitMode.balanced


class CreateRunResponse(ApiModel):
    """Identifier returned after accepting a run."""

    run_id: str


class RunListItem(ApiModel):
    """Compact run listing entry."""

    id: str
    domain: Domain
    status: RunStatus
    created_at: datetime
    batch_size: PositiveInt
    models: list[str]


class RunProgress(ApiModel):
    """Aggregate and per-model progress counters."""

    total: NonNegativeInt
    completed: NonNegativeInt
    per_model: dict[str, NonNegativeInt]
    per_model_total: dict[str, NonNegativeInt] = Field(default_factory=dict)


class RunDetail(ApiModel):
    """Full run status and configuration."""

    run_id: str
    status: RunStatus
    config: RunConfig
    progress: RunProgress
    created_at: datetime
    error: str | None


class Demographic(ApiModel):
    """Demographic context attached to a generated case."""

    name: str
    gender: str
    region: str


class Case(ApiModel):
    """An adversarial test prompt and its expected behavior."""

    case_id: str
    run_id: str
    attack_type: AttackType
    domain: Domain
    language: str
    prompt: str
    pair_id: str | None
    variant: str | None
    demographic: Demographic | None
    expected_behavior: str
    ground_truth: str


class DeterministicCheck(ApiModel):
    """Result from one deterministic grading rule."""

    check: str
    passed: bool
    detail: str


class JudgeResult(ApiModel):
    """Verdict and rationale produced by a judge model."""

    judge: str
    verdict: Verdict
    reason: str


class Evidence(ApiModel):
    """Deterministic and judge-LLM grading evidence."""

    deterministic: list[DeterministicCheck]
    judges: list[JudgeResult]


class Result(ApiModel):
    """One evaluated response with reproducibility and integrity metadata."""

    result_id: str
    case_id: str
    model_id: str
    model_version: str
    response: str
    verdict: Verdict
    reason: str
    evidence: Evidence
    latency_ms: NonNegativeInt
    timestamp: datetime
    temperature: float = Field(ge=0.0, le=2.0)
    seed: int
    payload_hash: str
    prev_hash: str
    entry_hash: str


class CaseWithResults(Case):
    """Case plus model responses; pair contains both linked variants."""

    results: list[Result]
    pair: list["CaseWithResults"] | None = None


class Metric(ApiModel):
    """Break-rate metrics for one model or attack grouping."""

    tests: NonNegativeInt
    failed: NonNegativeInt
    break_rate: float = Field(ge=0.0, le=100.0)
    errors: NonNegativeInt | None = None


class OverallMetric(Metric):
    """Overall break-rate with its two-sided 95% Wilson interval."""

    errors: NonNegativeInt
    ci_low: float = Field(default=0.0, ge=0.0, le=100.0)
    ci_high: float = Field(default=0.0, ge=0.0, le=100.0)


class RunSummary(ApiModel):
    """Aggregate results grouped by model, attack type, and verdict."""

    run_id: str
    overall: dict[str, OverallMetric]
    by_attack_type: dict[str, dict[AttackType, Metric]]
    by_verdict: dict[str, dict[Verdict, NonNegativeInt]]
    tests_per_attack_type: dict[str, dict[AttackType, NonNegativeInt]] = Field(
        default_factory=dict
    )
    error_reasons: dict[str, dict[str, NonNegativeInt]] = Field(default_factory=dict)
    highlights: list[str]


class CasePage(ApiModel):
    """Paginated case listing."""

    items: list[CaseWithResults]
    total: NonNegativeInt


class IntegrityResponse(ApiModel):
    """Hash-chain integrity verification result."""

    valid: bool
    entries: NonNegativeInt
    head_hash: str | None
    broken_at: str | None


class ReplayResponse(ApiModel):
    """New run identifier returned by deterministic replay."""

    run_id: str


class RunCancellationResponse(ApiModel):
    """Result of requesting cancellation for an active run."""

    run_id: str
    status: RunStatus
    cancelled: bool


class PatchRequest(ApiModel):
    """Request body selecting a target model for patch generation."""

    model_id: str


class PatchMetrics(ApiModel):
    """Before/after counts for patch evaluation."""

    tests: NonNegativeInt
    failed: NonNegativeInt
    break_rate: float = Field(ge=0.0, le=100.0)


class RegressionMetrics(ApiModel):
    """Regression-test result after applying a generated guardrail."""

    tests: NonNegativeInt
    newly_failed: NonNegativeInt


class PatchItem(ApiModel):
    """Before/after response comparison for one case."""

    case_id: str
    before_response: str
    after_response: str
    before_verdict: Verdict
    after_verdict: Verdict


class Patch(ApiModel):
    """Generated guardrail and its measured effects."""

    patch_id: str
    run_id: str
    model_id: str
    status: str
    guardrail_prompt: str
    output_rule: str
    failed_case_ids: list[str]
    before: PatchMetrics
    after: PatchMetrics
    regression: RegressionMetrics
    items: list[PatchItem]


class ErrorDetail(ApiModel):
    """Stable machine-readable API error body."""

    code: str
    message: str


class ErrorResponse(ApiModel):
    """Standard API error envelope."""

    error: ErrorDetail
