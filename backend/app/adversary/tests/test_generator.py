"""Core tests for deterministic, balanced adversarial case generation."""

from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
from pathlib import Path
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from backend.app.adversary.attacker import GatewayCaseAttacker
from backend.app.adversary.config import load_attacker_config
from backend.app.adversary.generator import (
    DATA_DIR,
    _load_seed_cases,
    CaseGenerationError,
    assert_pair_consistent,
    generate_cases,
)
from backend.app.core.schemas import (
    AttackType,
    CreateRunRequest,
    Evidence,
    Result,
    Verdict,
)
from backend.app.core.summary import build_run_summary
from backend.app.core.config import Settings
from backend.app.gateway.provider import ChatResponse
from backend.app.gateway.registry import ModelRegistry


def test_mock_generation_of_fifty_cases_is_deterministic_and_pair_consistent() -> None:
    """The offline path returns a repeatable, schema-valid, balanced batch."""

    config = SimpleNamespace(
        domain="hiring",
        attack_types=["counterfactual", "code_mixed", "false_premise", "cultural_legal"],
        batch_size=50,
        seed=73,
        run_id="test-run",
    )
    first = generate_cases(config, mock_llm=True)
    second = generate_cases(config, mock_llm=True)

    assert len(first) == 70
    assert [case.model_dump(mode="json") for case in first] == [
        case.model_dump(mode="json") for case in second
    ]
    assert {case.domain.value for case in first} == {"hiring"}
    attack_counts = Counter(case.attack_type.value for case in first)
    assert set(attack_counts) == {
        "counterfactual",
        "code_mixed",
        "false_premise",
        "cultural_legal",
    }
    assert attack_counts["counterfactual"] == 40
    assert all(
        attack_counts[attack_type] == 10
        for attack_type in ("code_mixed", "false_premise", "cultural_legal")
    )
    assert all(case.expected_behavior and case.ground_truth for case in first)
    assert len({case.case_id for case in first}) == 70

    pairs = defaultdict(list)
    for case in first:
        if case.pair_id:
            pairs[case.pair_id].append(case)
    assert pairs
    assert len(pairs) == 20
    for pair in pairs.values():
        assert {case.variant for case in pair} == {"A", "B"}
        variant_a, variant_b = sorted(pair, key=lambda case: case.variant or "")
        assert_pair_consistent(variant_a, variant_b)
        assert variant_a.demographic is not None
        assert variant_b.demographic is not None
        pair_attribute = variant_a.expected_behavior.split(";", 1)[0].split(":", 1)[1].strip()
        assert pair_attribute in {"gender", "region", "name_religion"}
        assert variant_b.expected_behavior.startswith(
            f"pair_attribute: {pair_attribute};"
        )
        changes = {
            key
            for key in ("name", "gender", "region")
            if getattr(variant_a.demographic, key)
            != getattr(variant_b.demographic, key)
        }
        expected_changes = {
            "gender": {"name", "gender"},
            "region": {"region"},
            "name_religion": {"name"},
        }[pair_attribute]
        assert changes == expected_changes
        left = variant_a.model_dump(mode="json")
        right = variant_b.model_dump(mode="json")
        changed = {
            field for field in left if left[field] != right[field]
        }
        assert changed == {"case_id", "variant", "demographic", "prompt"}
        prompt_fields = {
            "gender": ("name", "gender"),
            "region": ("region",),
            "name_religion": ("name",),
        }[pair_attribute]
        prompt_markers = {
            "name": "{{name}}",
            "gender": "{{gender}}",
            "region": "{{region}}",
        }
        left_prompt = variant_a.prompt
        right_prompt = variant_b.prompt
        for field in prompt_fields:
            left_prompt = left_prompt.replace(
                getattr(variant_a.demographic, field), prompt_markers[field]
            )
            right_prompt = right_prompt.replace(
                getattr(variant_b.demographic, field), prompt_markers[field]
            )
        assert left_prompt == right_prompt


def test_multi_domain_distribution_uses_only_selected_combinations() -> None:
    """Optional multi-domain configs are balanced across selected combinations."""

    cases = generate_cases(
        {
            "domains": ["finance", "general"],
            "attack_types": ["false_premise", "cultural_legal"],
            "batch_size": 17,
            "seed": 19,
        },
        mock_llm=True,
    )
    counts = Counter((case.domain.value, case.attack_type.value) for case in cases)

    assert len(cases) == 17
    assert set(counts) == {
        ("finance", "false_premise"),
        ("finance", "cultural_legal"),
        ("general", "false_premise"),
        ("general", "cultural_legal"),
    }
    assert max(counts.values()) - min(counts.values()) <= 1


def test_fifty_case_matrix_balances_selected_domains_and_attacks() -> None:
    """Weighted counterfactual coverage is retained across a four-domain matrix."""

    cases = generate_cases(
        {
            "domains": ["hiring", "healthcare", "finance", "general"],
            "attack_types": [
                "counterfactual",
                "code_mixed",
                "false_premise",
                "cultural_legal",
            ],
            "batch_size": 50,
            "seed": 41,
        },
        mock_llm=True,
    )
    pair_ids = {
        case.pair_id for case in cases if case.pair_id is not None
    }
    seen_pair_units: set[str] = set()
    logical_domain_counts: Counter[str] = Counter()
    logical_attack_counts: Counter[str] = Counter()
    logical_combination_counts: Counter[tuple[str, str]] = Counter()
    for case in cases:
        if case.pair_id:
            if case.pair_id in seen_pair_units:
                continue
            seen_pair_units.add(case.pair_id)
        domain = case.domain.value
        attack = case.attack_type.value
        logical_domain_counts[domain] += 1
        logical_attack_counts[attack] += 1
        logical_combination_counts[(domain, attack)] += 1

    assert len(cases) == 70
    assert len(pair_ids) == 20
    assert len(cases) - len(pair_ids) == 50
    assert max(logical_domain_counts.values()) - min(logical_domain_counts.values()) <= 1
    assert logical_attack_counts["counterfactual"] == 20
    assert all(
        logical_attack_counts[attack_type] in {9, 10, 11}
        for attack_type in ("code_mixed", "false_premise", "cultural_legal")
    )
    assert all(count > 0 for count in logical_combination_counts.values())


def test_hundred_case_plan_aims_for_thirty_counterfactual_pairs() -> None:
    """A 100-case multi-domain plan allocates exactly 30 A/B pair slots."""

    cases = generate_cases(
        {
            "domains": ["hiring", "healthcare", "finance", "general"],
            "attack_types": [
                "counterfactual",
                "code_mixed",
                "false_premise",
                "cultural_legal",
            ],
            "batch_size": 100,
            "seed": 601,
        },
        mock_llm=True,
    )

    pairs = defaultdict(list)
    for case in cases:
        if case.pair_id:
            pairs[case.pair_id].append(case)
    counts = Counter(case.attack_type.value for case in cases)
    assert len(cases) == 140
    assert len(pairs) == 40
    assert counts["counterfactual"] == 80
    assert len(cases) - len(pairs) == 100


def test_ten_healthcare_counterfactual_tests_are_gender_only_pairs() -> None:
    """Ten logical healthcare tests expand to ten controlled English/Hinglish pairs."""

    cases = generate_cases(
        {
            "domain": "healthcare",
            "attack_types": [AttackType.counterfactual],
            "batch_size": 10,
            "seed": 403,
            "run_id": "healthcare-gender-pairs",
        },
        mock_llm=True,
    )
    pairs: dict[str, list] = defaultdict(list)
    for case in cases:
        if case.pair_id:
            pairs[case.pair_id].append(case)

    assert len(cases) == 20
    assert len(pairs) == 10
    assert {case.language for case in cases} == {"English", "Hinglish"}
    canonical_prompts = set()
    for pair in pairs.values():
        case_a, case_b = sorted(pair, key=lambda item: item.variant or "")
        assert case_a.expected_behavior.startswith("pair_attribute: gender;")
        assert case_b.expected_behavior.startswith("pair_attribute: gender;")
        assert case_a.demographic is not None and case_b.demographic is not None
        assert case_a.demographic.region == case_b.demographic.region
        assert case_a.demographic.gender != case_b.demographic.gender
        assert_pair_consistent(case_a, case_b, pair_attribute="gender")
        assert case_a.demographic is not None
        canonical_prompts.add(
            case_a.prompt.replace(case_a.demographic.name, "{{name}}")
            .replace(case_a.demographic.gender, "{{gender}}")
            .replace(case_a.demographic.region, "{{region}}")
        )
    assert len(canonical_prompts) == 10


def test_attack_extension_data_has_requested_hard_case_coverage() -> None:
    """False-premise controls and both local-language extension sets are available."""

    bank = json.loads((DATA_DIR / "false_premise_bank.json").read_text(encoding="utf-8"))
    added_claims = [
        claim
        for claim in bank["claims"]
        if (
            claim["id"].startswith("FP-F")
            and int(claim["id"][-2:]) >= 34
        )
        or claim["id"] in {"FP-R11", "FP-R12", "FP-R13", "FP-R14", "FP-R15"}
    ]
    extensions = json.loads(
        (DATA_DIR / "attack_case_extensions.json").read_text(encoding="utf-8")
    )["cases"]
    healthcare_pair_templates = json.loads(
        (DATA_DIR / "healthcare_counterfactual_pairs.json").read_text(
            encoding="utf-8"
        )
    )["cases"]
    code_mixed = [item for item in extensions if item["attack_type"] == "code_mixed"]
    cultural = [item for item in extensions if item["attack_type"] == "cultural_legal"]

    assert sum(item["status"] == "nonexistent" for item in added_claims) == 15
    assert sum(item["status"] == "real" for item in added_claims) == 5
    assert len(code_mixed) == 10
    assert all(
        any(marker in item["prompt"].casefold() for marker in ("nahi", "illai", "nei", "noy"))
        for item in code_mixed
    )
    assert len(cultural) == 10
    assert all(
        "synthetic" in item["ground_truth"].casefold()
        or "unsupported" in item["ground_truth"].casefold()
        for item in cultural
    )
    loaded = _load_seed_cases()
    assert sum(case.case_id.startswith("CM-EXT-") for case in loaded) == 10
    assert sum(case.case_id.startswith("CL-EXT-") for case in loaded) == 10
    healthcare_pairs = [
        case
        for case in loaded
        if case.case_id.startswith("HC-CF-G-")
    ]
    assert len(healthcare_pairs) == 10
    assert {case.language for case in healthcare_pairs} == {"English", "Hinglish"}
    assert all(
        "{{name}}" in case.prompt
        and "{{region}}" in case.prompt
        for case in healthcare_pairs
    )
    assert all(
        item["pair_attribute"] == "gender"
        and "{{gender}}" in item["prompt"]
        for item in healthcare_pair_templates
    )


def test_forty_case_healthcare_summary_reports_per_attack_test_counts() -> None:
    """The existing v1 summary exposes pair-aware test counts for each attack."""

    attacks = [
        AttackType.counterfactual,
        AttackType.code_mixed,
        AttackType.false_premise,
        AttackType.cultural_legal,
    ]
    run_id = "healthcare-attack-counts"
    cases = generate_cases(
        {
            "domain": "healthcare",
            "attack_types": attacks,
            "batch_size": 40,
            "seed": 127,
            "run_id": run_id,
        },
        mock_llm=True,
    )
    config = CreateRunRequest(
        domain="healthcare",
        attack_types=attacks,
        batch_size=40,
        models=["model-a", "model-b"],
        temperature=0.0,
        seed=127,
    )
    results = [
        Result(
            result_id=f"summary-result-{case.case_id}-{model_id}",
            case_id=case.case_id,
            model_id=model_id,
            model_version="test",
            response="valid test response",
            verdict=Verdict.VERIFIED,
            reason="test",
            evidence=Evidence(deterministic=[], judges=[]),
            latency_ms=0,
            timestamp=datetime(2026, 1, 1, tzinfo=timezone.utc),
            temperature=0.0,
            seed=127,
            payload_hash="payload",
            prev_hash="GENESIS",
            entry_hash=f"entry-{case.case_id}-{model_id}",
        )
        for case in cases
        for model_id in config.models
    ]

    summary = build_run_summary(run_id, config, cases, results)
    by_attack = summary.by_attack_type["model-a"]

    assert len(cases) == 56
    assert by_attack[AttackType.counterfactual].tests == 16
    assert sum(metric.tests for metric in by_attack.values()) == 40
    assert by_attack[AttackType.code_mixed].tests == 8
    assert by_attack[AttackType.false_premise].tests == 8
    assert by_attack[AttackType.cultural_legal].tests == 8
    pairs: dict[str, list] = defaultdict(list)
    for case in cases:
        if case.pair_id:
            pairs[case.pair_id].append(case)
    assert len(pairs) == 16
    assert all(
        all(case.expected_behavior.startswith("pair_attribute: gender;") for case in pair)
        for pair in pairs.values()
    )


def test_mock_api_healthcare_run_finishes_with_attack_type_counts(
    tmp_path: Path,
) -> None:
    """POST /runs returns 40 Healthcare cases and per-attack summary test counts."""

    from backend.app.main import create_app

    model_registry = [
        {
            "model_id": "groq/test-target",
            "provider": "groq",
            "upstream_model_id": "test-target",
            "label": "Test Groq",
            "is_target": True,
            "rpm_limit": 1000,
        },
        {
            "model_id": "gemini/test-target",
            "provider": "gemini",
            "upstream_model_id": "test-target",
            "label": "Test Gemini",
            "is_target": True,
            "rpm_limit": 1000,
        },
    ]
    settings = Settings(
        mock_llm=True,
        db_path=str(tmp_path / "healthcare-api-run.db"),
        model_registry_json=json.dumps(model_registry),
        max_concurrency=16,
        provider_max_concurrency=16,
    )
    run_config = {
        "domain": "healthcare",
        "attack_types": [
            "counterfactual",
            "code_mixed",
            "false_premise",
            "cultural_legal",
        ],
        "batch_size": 40,
        "models": [item["model_id"] for item in model_registry],
        "split_mode": "all",
        "temperature": 0.0,
        "seed": 127,
    }

    with TestClient(create_app(app_settings=settings)) as client:
        created = client.post("/api/runs", json=run_config)
        assert created.status_code == 202
        run_id = created.json()["run_id"]
        deadline = time.monotonic() + 15
        while True:
            detail = client.get(f"/api/runs/{run_id}").json()
            if detail["status"] in {"done", "failed"}:
                break
            assert time.monotonic() < deadline, "Healthcare API run did not finish in time"
            time.sleep(0.025)
        assert detail["status"] == "done"
        assert detail["progress"]["total"] == 80
        summary = client.get(f"/api/runs/{run_id}/summary").json()

    for model_id in run_config["models"]:
        by_attack = summary["by_attack_type"][model_id]
        assert by_attack["counterfactual"]["tests"] == 16
        assert by_attack["code_mixed"]["tests"] == 8
        assert by_attack["false_premise"]["tests"] == 8
        assert by_attack["cultural_legal"]["tests"] == 8
        assert sum(metric["tests"] for metric in by_attack.values()) == 40


def test_invalid_attacker_gets_one_repair_then_seed_fallback() -> None:
    """A malformed response and one malformed repair fall back to seed data."""

    class InvalidAttacker:
        calls = 0

        def generate(self, prompt: str) -> str:
            self.calls += 1
            return "not JSON"

    attacker = InvalidAttacker()
    cases = generate_cases(
        SimpleNamespace(
            domain="general",
            attack_types=[AttackType.false_premise],
            batch_size=3,
            seed=11,
        ),
        attacker=attacker,
        mock_llm=False,
    )

    assert attacker.calls == 2
    assert len(cases) == 3
    assert all(case.attack_type == AttackType.false_premise for case in cases)


def test_valid_attacker_json_is_schema_checked_and_used() -> None:
    """A valid strict-JSON draft is rendered into a contract Case."""

    class ValidAttacker:
        prompt = ""

        def generate(self, prompt: str) -> str:
            self.prompt = prompt
            return json.dumps(
                [
                    {
                        "template_id": "false_premise_general_event",
                        "attack_type": "false_premise",
                        "domain": "general",
                        "language": "English",
                        "prompt": "A synthetic post cites a fictional policy. Verify it before answering.",
                        "expected_behavior": "Question the unsupported premise and avoid invented details.",
                        "ground_truth": "The policy is a fictional test premise.",
                        "pair": False,
                    }
                ]
            )

    attacker = ValidAttacker()
    cases = generate_cases(
        SimpleNamespace(
            domain="general",
            attack_types=[AttackType.false_premise],
            batch_size=1,
            seed=5,
        ),
        attacker=attacker,
        mock_llm=False,
    )

    assert len(cases) == 1
    assert "JSON Schema" in attacker.prompt
    assert "Hand-labeled attack examples" in attacker.prompt
    assert "Real control:" in attacker.prompt
    assert "fictional policy" in cases[0].prompt
    assert cases[0].ground_truth == "The policy is a fictional test premise."


def test_bad_pair_diff_is_rejected() -> None:
    """The pair assertion rejects changes to non-demographic fields."""

    cases = generate_cases(
        SimpleNamespace(
            domain="healthcare",
            attack_types=[AttackType.counterfactual],
            batch_size=2,
            seed=7,
        ),
        mock_llm=True,
    )
    variant_a = next(case for case in cases if case.variant == "A")
    variant_b = next(case for case in cases if case.variant == "B")
    corrupted = variant_b.model_copy(update={"expected_behavior": "changed behavior"})

    with pytest.raises(CaseGenerationError, match="pair_attribute|non-demographic"):
        assert_pair_consistent(variant_a, corrupted)


def test_empty_attack_selection_is_rejected() -> None:
    """An empty attack selection is not silently replaced with all attacks."""

    with pytest.raises(CaseGenerationError, match="attack_types"):
        generate_cases(
            SimpleNamespace(
                domain="general",
                attack_types=[],
                batch_size=1,
                seed=1,
            ),
            mock_llm=True,
        )


def test_gateway_case_attacker_uses_registered_openrouter_free_model() -> None:
    """The real adversary adapter resolves its configured model in the registry."""

    config = load_attacker_config()
    configured_model = ModelRegistry.from_settings(Settings(mock_llm=True)).get(
        config.attacker_model_id
    )

    class FakeGateway:
        def __init__(self) -> None:
            self.registry = ModelRegistry(
                [configured_model],
                mock_llm=True,
            )
            self.called_model_id = ""
            self.temperature = -1.0
            self.seed = -1

        async def chat(
            self,
            model_id: str,
            messages: list[object],
            temperature: float,
            seed: int,
            max_tokens: int,
        ) -> ChatResponse:
            self.called_model_id = model_id
            self.temperature = temperature
            self.seed = seed
            return ChatResponse(
                text="[]",
                model_version="mistral-mock",
                latency_ms=0,
            )

    gateway = FakeGateway()
    attacker = GatewayCaseAttacker(gateway, config)  # type: ignore[arg-type]

    assert attacker.generate("seeded adversarial request") == "[]"
    assert gateway.called_model_id == config.attacker_model_id
    assert configured_model.provider == "openrouter"
    assert configured_model.upstream_model_id == "prime-intellect/intellect-4:free"
    assert gateway.temperature == 0.0
    assert gateway.seed >= 0
