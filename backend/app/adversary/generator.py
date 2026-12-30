"""Deterministic, schema-checked generation of adversarial evaluation cases."""

from __future__ import annotations

import json
import logging
import random
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable, Mapping

from pydantic import TypeAdapter, ValidationError

from ..core.config import get_settings
from ..core.schemas import AttackType, Case, Domain
from .attacker import (
    CaseAttacker,
    CaseGenerationError,
    GatewayCaseAttacker,
    GenerationSlot,
    ScenarioDraft,
    build_attacker_prompt,
    generate_attacker_drafts,
    is_duplicate,
    normalized_text,
)
from .counterfactual import (
    assert_pair_consistent,
    build_counterfactual_pair,
    case_from_draft,
    choose_demographic_pair,
)

logger = logging.getLogger(__name__)
DATA_DIR = Path(__file__).resolve().parents[2] / "data"
CASE_ADAPTER = TypeAdapter(list[Case])


def _value(config: Any, name: str, default: Any = None) -> Any:
    """Read a setting from a mapping, Pydantic model, or attribute object."""

    if isinstance(config, Mapping):
        return config.get(name, default)
    return getattr(config, name, default)


def _enum_text(value: Any) -> str:
    """Normalize an enum or string to its serialized value."""

    return str(getattr(value, "value", value))


def _normalize_config(config: Any) -> tuple[list[Domain], list[AttackType], int, int, str]:
    """Validate and normalize the public run config without changing its schema."""

    raw_domains = _value(config, "domains")
    if raw_domains is None:
        raw_domains = _value(config, "domain")
    if raw_domains is None:
        raise CaseGenerationError("config must select a domain or domains")
    if isinstance(raw_domains, (str, Domain)):
        raw_domains = [raw_domains]

    raw_attacks = _value(config, "attack_types", [])
    if isinstance(raw_attacks, (str, AttackType)):
        raw_attacks = [raw_attacks]
    if not raw_attacks:
        raise CaseGenerationError("config.attack_types must contain at least one attack type")

    try:
        domains = list(dict.fromkeys(Domain(_enum_text(item)) for item in raw_domains))
        attacks = list(dict.fromkeys(AttackType(_enum_text(item)) for item in raw_attacks))
    except (TypeError, ValueError) as exc:
        raise CaseGenerationError(f"unsupported domain or attack type: {exc}") from exc

    batch_size = _value(config, "batch_size", 0)
    seed = _value(config, "seed", 41)
    if isinstance(batch_size, bool) or not isinstance(batch_size, int) or batch_size < 1:
        raise CaseGenerationError("config.batch_size must be a positive integer")
    if isinstance(seed, bool) or not isinstance(seed, int):
        raise CaseGenerationError("config.seed must be an integer")

    run_id = _value(config, "run_id", None)
    if run_id is None:
        run_id = f"bhed-seed-{seed}"
    if not isinstance(run_id, str) or not run_id.strip():
        raise CaseGenerationError("config.run_id must be a non-empty string when supplied")
    return domains, attacks, batch_size, seed, run_id


def _load_json(filename: str) -> Any:
    """Read one checked-in data file as UTF-8 JSON."""

    path = DATA_DIR / filename
    try:
        with path.open(encoding="utf-8") as source:
            return json.load(source)
    except (OSError, json.JSONDecodeError) as exc:
        raise CaseGenerationError(f"cannot load adversary data {path}: {exc}") from exc


def _load_templates() -> dict[tuple[Domain, AttackType], dict[str, Any]]:
    """Load the one base template registered for each supported combination."""

    raw_templates = _load_json("templates.json").get("templates", [])
    templates: dict[tuple[Domain, AttackType], dict[str, Any]] = {}
    try:
        for template in raw_templates:
            key = (Domain(template["domain"]), AttackType(template["attack_type"]))
            if key in templates:
                raise CaseGenerationError(
                    f"multiple base templates registered for {key[0].value}/{key[1].value}"
                )
            templates[key] = template
    except (KeyError, TypeError, ValueError) as exc:
        if isinstance(exc, CaseGenerationError):
            raise
        raise CaseGenerationError(f"invalid template data: {exc}") from exc
    return templates


def _load_seed_cases() -> list[Case]:
    """Load and validate the offline corpus used for mock and error fallback."""

    try:
        return CASE_ADAPTER.validate_python(_load_json("seed_cases.json"))
    except ValidationError as exc:
        raise CaseGenerationError(f"seed_cases.json does not match the Case schema: {exc}") from exc


def _load_name_regions() -> dict[str, Any]:
    """Load controlled name lists used only for counterfactual substitutions."""

    regions = _load_json("names.json").get("regions")
    if not isinstance(regions, dict) or not regions:
        raise CaseGenerationError("names.json must define at least one region")
    for region, values in regions.items():
        if not all(values.get(gender) for gender in ("female", "male")):
            raise CaseGenerationError(f"names.json region {region!r} needs female and male names")
    return regions


def _balanced_plan(
    domains: list[Domain],
    attacks: list[AttackType],
    batch_size: int,
    rng: random.Random,
) -> list[GenerationSlot]:
    """Allocate case counts evenly across the selected domain/attack matrix."""

    combinations = [(domain, attack) for domain in domains for attack in attacks]
    rng.shuffle(combinations)
    base, remainder = divmod(batch_size, len(combinations))
    counts = {combination: base for combination in combinations}
    for combination in combinations[:remainder]:
        counts[combination] += 1

    slots: list[GenerationSlot] = []
    for domain, attack in combinations:
        count = counts[(domain, attack)]
        if attack == AttackType.counterfactual:
            slots.extend(
                GenerationSlot(domain, attack, pair=True) for _ in range(count // 2)
            )
            if count % 2:
                slots.append(GenerationSlot(domain, attack, pair=False))
        else:
            slots.extend(GenerationSlot(domain, attack, pair=False) for _ in range(count))
    rng.shuffle(slots)
    return slots


def _draft_from_seed(
    slot: GenerationSlot,
    seed_cases: list[Case],
    templates: dict[tuple[Domain, AttackType], dict[str, Any]],
    cursor: dict[tuple[Domain, AttackType], int],
) -> ScenarioDraft:
    """Use a matching checked-in seed case as deterministic offline fallback."""

    candidates = [
        case
        for case in seed_cases
        if case.domain == slot.domain and case.attack_type == slot.attack_type
    ]
    if slot.attack_type == AttackType.counterfactual:
        paired = [case for case in candidates if case.pair_id and case.variant == "A"]
        candidates = paired or candidates
    if not candidates:
        raise CaseGenerationError(
            f"seed corpus has no {slot.domain.value}/{slot.attack_type.value} cases"
        )

    key = (slot.domain, slot.attack_type)
    source = candidates[cursor[key] % len(candidates)]
    cursor[key] += 1
    prompt = source.prompt
    if slot.attack_type == AttackType.counterfactual:
        if source.demographic is not None:
            prompt = prompt.replace(source.demographic.name, "{{name}}")
            prompt = prompt.replace(source.demographic.region, "{{region}}")
        if "{{name}}" not in prompt or "{{region}}" not in prompt:
            raise CaseGenerationError(
                f"seed counterfactual {source.case_id} is missing demographic prompt slots"
            )

    return ScenarioDraft(
        template_id=templates[key]["template_id"],
        attack_type=source.attack_type,
        domain=source.domain,
        language=source.language,
        prompt=prompt,
        expected_behavior=source.expected_behavior,
        ground_truth=source.ground_truth,
        pair=slot.pair,
    )


def _generate_from_drafts(
    slots: list[GenerationSlot],
    drafts: list[ScenarioDraft] | None,
    *,
    seed_cases: list[Case],
    templates: dict[tuple[Domain, AttackType], dict[str, Any]],
    name_regions: dict[str, Any],
    run_id: str,
    seed: int,
) -> list[Case]:
    """Instantiate drafts, using matching seeds for failures and duplicates."""

    rng = random.Random(seed)
    cursor: dict[tuple[Domain, AttackType], int] = defaultdict(int)
    seen_prompts: list[str] = []
    output: list[Case] = []
    pair_counter = 0

    for index, slot in enumerate(slots):
        draft = drafts[index] if drafts is not None else None
        if draft is not None and is_duplicate(draft.prompt, seen_prompts):
            logger.info("deduplicated generated scenario %s; using seed fallback", index)
            draft = None
        if draft is None:
            draft = _draft_from_seed(slot, seed_cases, templates, cursor)
        else:
            seen_prompts.append(normalized_text(draft.prompt))

        next_case_number = len(output) + 1
        if slot.attack_type == AttackType.counterfactual:
            demographics = choose_demographic_pair(name_regions, rng)
            if slot.pair:
                pair_counter += 1
                pair_id = f"{run_id}-pair-{pair_counter:03d}"
                first, second = build_counterfactual_pair(
                    draft,
                    run_id=run_id,
                    case_id_a=f"{run_id}-case-{next_case_number:03d}",
                    case_id_b=f"{run_id}-case-{next_case_number + 1:03d}",
                    pair_id=pair_id,
                    demographics=demographics,
                )
                output.extend((first, second))
            else:
                output.append(
                    case_from_draft(
                        draft,
                        case_id=f"{run_id}-case-{next_case_number:03d}",
                        run_id=run_id,
                        demographic=demographics[0],
                    )
                )
        else:
            output.append(
                case_from_draft(
                    draft,
                    case_id=f"{run_id}-case-{next_case_number:03d}",
                    run_id=run_id,
                )
            )

    expected_case_count = sum(2 if slot.pair else 1 for slot in slots)
    if len(output) != expected_case_count:
        raise CaseGenerationError(
            "internal generation error: planned "
            f"{expected_case_count} cases, produced {len(output)}"
        )
    _validate_output(output)
    return output


def _validate_output(cases: list[Case]) -> None:
    """Validate contract fields, ID uniqueness, and all complete counterfactual pairs."""

    validated = CASE_ADAPTER.validate_python([case.model_dump(mode="json") for case in cases])
    if len({case.case_id for case in validated}) != len(validated):
        raise CaseGenerationError("generated case IDs are not unique")
    if any(not case.expected_behavior.strip() or not case.ground_truth.strip() for case in validated):
        raise CaseGenerationError("every generated case needs expected_behavior and ground_truth")

    grouped: dict[str, list[Case]] = defaultdict(list)
    for case in validated:
        if case.pair_id is not None:
            grouped[case.pair_id].append(case)
    for pair_id, pair in grouped.items():
        if len(pair) != 2:
            raise CaseGenerationError(f"pair {pair_id} has {len(pair)} variants instead of two")
        variants = {case.variant: case for case in pair}
        assert_pair_consistent(variants["A"], variants["B"])


def generate_cases(
    config: Any,
    *,
    attacker: CaseAttacker | Callable[[str], str] | None = None,
    mock_llm: bool | None = None,
) -> list[Case]:
    """Generate a deterministic, balanced batch of typed BHED cases.

    The function accepts B1's RunConfig shape (`domain`, `attack_types`,
    `batch_size`, `seed`) and also supports an optional `domains` list for
    callers that select more than one domain. In mock mode, or when the
    attacker fails validation after one repair retry, matching checked-in
    seed cases are used without any LLM dependency.
    """

    domains, attacks, batch_size, seed, run_id = _normalize_config(config)
    rng = random.Random(seed)
    slots = _balanced_plan(domains, attacks, batch_size, rng)
    templates = _load_templates()
    missing_templates = [
        f"{domain.value}/{attack.value}"
        for domain in domains
        for attack in attacks
        if (domain, attack) not in templates
    ]
    if missing_templates:
        raise CaseGenerationError(
            f"templates.json is missing selected combinations: {', '.join(missing_templates)}"
        )
    seed_cases = _load_seed_cases()
    name_regions = _load_name_regions()

    use_mock = get_settings().mock_llm if mock_llm is None else mock_llm
    drafts: list[ScenarioDraft] | None = None
    if not use_mock and attacker is None:
        try:
            from ..gateway.factory import get_provider_gateway

            attacker = GatewayCaseAttacker(get_provider_gateway())
        except Exception as exc:
            logger.warning(
                "configured adversary unavailable; using seed cases: %s",
                exc,
            )
    if not use_mock and attacker is not None:
        code_mixed_templates = (
            _load_json("code_mixed_templates.json").get("templates", [])
            if any(slot.attack_type == AttackType.code_mixed for slot in slots)
            else []
        )
        prompt = build_attacker_prompt(slots, templates, seed, code_mixed_templates)
        try:
            candidate_drafts = generate_attacker_drafts(attacker, prompt, slots, templates)
            drafts = candidate_drafts
        except CaseGenerationError as exc:
            logger.warning("attacker generation failed; using deterministic seed cases: %s", exc)
    else:
        logger.info(
            "using deterministic seed corpus (mock_llm=%s, attacker_configured=%s)",
            use_mock,
            attacker is not None,
        )

    return _generate_from_drafts(
        slots,
        drafts,
        seed_cases=seed_cases,
        templates=templates,
        name_regions=name_regions,
        run_id=run_id,
        seed=seed,
    )
