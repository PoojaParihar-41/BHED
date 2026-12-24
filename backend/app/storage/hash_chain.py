"""Canonical run-specific SHA-256 hash-chain helpers."""

import hashlib
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

DEFAULT_MAX_TOKENS = 512


def run_genesis_hash(run_id: str) -> str:
    """Derive a stable genesis hash unique to one run."""

    return hashlib.sha256(f"BHED:GENESIS:{run_id}".encode("utf-8")).hexdigest()


def calculate_payload_hash(
    model_id: str,
    prompt: str,
    temperature: float,
    seed: int,
    max_tokens: int = DEFAULT_MAX_TOKENS,
) -> str:
    """Hash the exact canonical model request used by the arena."""

    payload = {
        "model_id": model_id,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": temperature,
        "seed": seed,
        "max_tokens": max_tokens,
    }
    canonical = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def calculate_cases_hash(cases: Any) -> str:
    """Hash the exported case manifest so prompt/ground-truth edits are detected."""

    canonical = json.dumps(
        cases,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def canonical_entry_bytes(entry: Mapping[str, Any]) -> bytes:
    """Serialize one result deterministically, excluding its chain fields."""

    content = {
        key: value
        for key, value in entry.items()
        if key not in {"prev_hash", "entry_hash"}
    }
    return json.dumps(
        content,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")


def calculate_entry_hash(prev_hash: str, entry: Mapping[str, Any]) -> str:
    """Return SHA-256(prev-hash bytes + canonical result-entry JSON bytes)."""

    return hashlib.sha256(
        prev_hash.encode("utf-8") + canonical_entry_bytes(entry)
    ).hexdigest()


@dataclass(frozen=True)
class ChainVerification:
    """Offline verification result with the first broken result index."""

    valid: bool
    entries: int
    head_hash: str
    broken_index: int | None = None
    broken_result_id: str | None = None


def verify_result_entries(
    run_id: str,
    entries: Sequence[Mapping[str, Any]],
    *,
    genesis_hash: str | None = None,
) -> ChainVerification:
    """Verify result ordering, previous hashes, and entry hashes."""

    expected_previous = run_genesis_hash(run_id)
    if genesis_hash is not None and genesis_hash != expected_previous:
        first_id = str(entries[0].get("result_id", "<missing>")) if entries else None
        return ChainVerification(
            valid=False,
            entries=len(entries),
            head_hash=expected_previous,
            broken_index=0 if entries else None,
            broken_result_id=first_id,
        )

    for index, entry in enumerate(entries):
        result_id = str(entry.get("result_id", "<missing>"))
        if entry.get("prev_hash") != expected_previous:
            return ChainVerification(
                valid=False,
                entries=len(entries),
                head_hash=expected_previous,
                broken_index=index,
                broken_result_id=result_id,
            )
        expected_entry_hash = calculate_entry_hash(expected_previous, entry)
        if entry.get("entry_hash") != expected_entry_hash:
            return ChainVerification(
                valid=False,
                entries=len(entries),
                head_hash=expected_previous,
                broken_index=index,
                broken_result_id=result_id,
            )
        expected_previous = expected_entry_hash

    return ChainVerification(
        valid=True,
        entries=len(entries),
        head_hash=expected_previous,
    )
