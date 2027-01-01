"""SQLite migrations and repository functions for BHED runs and results."""

import json
import sqlite3
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Iterator

from ..core.config import PROJECT_ROOT, get_settings
from ..core.progress import (
    assign_test_units,
    assigned_test_totals,
    completed_test_counts,
    logical_test_units,
    per_model_case_totals,
)
from ..core.schemas import (
    Case,
    CasePage,
    CaseWithResults,
    Result,
    RunConfig,
    RunDetail,
    IntegrityResponse,
    RunListItem,
    RunProgress,
    RunStatus,
    SplitMode,
    Verdict,
)
from ..core.progress import (
    assigned_test_totals,
    assign_test_units,
    completed_test_counts,
    logical_test_units,
    per_model_case_totals,
)
from .hash_chain import (
    calculate_cases_hash,
    calculate_entry_hash,
    run_genesis_hash,
    verify_result_entries,
)


def utc_now() -> datetime:
    """Return an aware UTC timestamp."""

    return datetime.now(timezone.utc)


def iso_utc(value: datetime | None = None) -> str:
    """Serialize a UTC timestamp using an explicit ``Z`` suffix."""

    stamp = value or utc_now()
    return stamp.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


@dataclass(frozen=True)
class SummarySnapshot:
    """Consistent run inputs and cache revision for summary aggregation."""

    run: RunDetail
    cases: list[Case]
    results: list[Result]
    revision: tuple[str, int, int, str]


class SQLiteRepository:
    """Small connection-per-operation SQLite repository."""

    def __init__(self, db_path: str | Path) -> None:
        raw_path = str(db_path)
        path = Path(raw_path)
        self.db_path = path if path.is_absolute() else PROJECT_ROOT / path

    @contextmanager
    def _connection(self) -> Iterator[sqlite3.Connection]:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.db_path, timeout=30.0)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def initialize(self) -> None:
        """Apply idempotent schema migrations before the API accepts requests."""

        with self._connection() as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    version INTEGER PRIMARY KEY,
                    applied_at TEXT NOT NULL
                )
                """
            )
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS runs (
                    id TEXT PRIMARY KEY,
                    domain TEXT NOT NULL,
                    genesis_hash TEXT NOT NULL,
                    status TEXT NOT NULL,
                    config_json TEXT NOT NULL,
                    progress_total INTEGER NOT NULL DEFAULT 0,
                    progress_completed INTEGER NOT NULL DEFAULT 0,
                    per_model_json TEXT NOT NULL DEFAULT '{}',
                    per_model_total_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    error TEXT
                );

                CREATE TABLE IF NOT EXISTS cases (
                    case_id TEXT PRIMARY KEY,
                    run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
                    attack_type TEXT NOT NULL,
                    domain TEXT NOT NULL,
                    language TEXT NOT NULL,
                    prompt TEXT NOT NULL,
                    pair_id TEXT,
                    variant TEXT,
                    demographic_json TEXT,
                    expected_behavior TEXT NOT NULL,
                    ground_truth TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_cases_run_pair
                    ON cases(run_id, pair_id, variant);
                CREATE INDEX IF NOT EXISTS idx_cases_run_attack
                    ON cases(run_id, attack_type);

                CREATE TABLE IF NOT EXISTS results (
                    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
                    result_id TEXT NOT NULL UNIQUE,
                    case_id TEXT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
                    model_id TEXT NOT NULL,
                    verdict TEXT NOT NULL,
                    prev_hash TEXT NOT NULL,
                    entry_hash TEXT NOT NULL,
                    result_json TEXT NOT NULL,
                    UNIQUE(case_id, model_id)
                );

                CREATE INDEX IF NOT EXISTS idx_results_case
                    ON results(case_id);
                CREATE INDEX IF NOT EXISTS idx_results_model_verdict
                    ON results(model_id, verdict);
                """
            )
            result_columns = {
                column["name"]
                for column in connection.execute("PRAGMA table_info(results)")
            }
            if "prev_hash" not in result_columns:
                connection.execute(
                    "ALTER TABLE results ADD COLUMN prev_hash TEXT NOT NULL DEFAULT 'GENESIS'"
                )
            if "entry_hash" not in result_columns:
                connection.execute(
                    "ALTER TABLE results ADD COLUMN entry_hash TEXT NOT NULL DEFAULT ''"
                )
            run_columns = {
                column["name"]
                for column in connection.execute("PRAGMA table_info(runs)")
            }
            if "genesis_hash" not in run_columns:
                connection.execute(
                    "ALTER TABLE runs ADD COLUMN genesis_hash TEXT NOT NULL DEFAULT ''"
                )
            if "per_model_total_json" not in run_columns:
                connection.execute(
                    "ALTER TABLE runs ADD COLUMN per_model_total_json TEXT NOT NULL DEFAULT '{}'"
                )
                for row in connection.execute("SELECT id FROM runs").fetchall():
                    self._reconcile_progress(connection, row["id"])
            for row in connection.execute(
                "SELECT id FROM runs WHERE per_model_total_json = '{}'"
            ).fetchall():
            connection.execute(
                """
                INSERT OR IGNORE INTO schema_migrations(version, applied_at)
                VALUES (3, ?)
                """,
                (iso_utc(),),
            )
            uninitialized_progress = connection.execute(
                "SELECT id FROM runs WHERE per_model_total_json = '{}'"
            ).fetchall()
            for row in uninitialized_progress:
                self._reconcile_progress(connection, row["id"])
            legacy_runs = connection.execute(
                "SELECT id FROM runs WHERE genesis_hash = ''"
            ).fetchall()
            for row in legacy_runs:
                genesis = run_genesis_hash(row["id"])
                connection.execute(
                    "UPDATE runs SET genesis_hash = ? WHERE id = ?",
                    (genesis, row["id"]),
                )
                self._rebuild_run_chain(connection, row["id"], genesis)
            connection.execute(
                """
                INSERT OR IGNORE INTO schema_migrations(version, applied_at)
                VALUES (2, ?)
                """,
                (iso_utc(),),
            )
            connection.execute(
                """
                INSERT OR IGNORE INTO schema_migrations(version, applied_at)
                VALUES (3, ?)
                """,
                (iso_utc(),),
            )

    def create_run(self, run_id: str, config: RunConfig) -> RunDetail:
        """Persist a queued run and initialize per-model progress counters."""

        created_at = iso_utc()
        per_model = {model_id: 0 for model_id in config.models}
        per_model_total = per_model_case_totals(
            config.batch_size,
            config.models,
            config.split_mode,
        )
        progress_total = sum(per_model_total.values())
        with self._connection() as connection:
            connection.execute(
                """
                INSERT INTO runs(
                    id, domain, genesis_hash, status, config_json, progress_total,
                    progress_completed, per_model_json, per_model_total_json,
                    created_at, error
                ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, NULL)
                """,
                (
                    run_id,
                    config.domain.value,
                    run_genesis_hash(run_id),
                    RunStatus.queued.value,
                    config.model_dump_json(),
                    progress_total,
                    json.dumps(per_model, sort_keys=True),
                    json.dumps(per_model_total, sort_keys=True),
                    created_at,
                ),
            )
        return RunDetail(
            run_id=run_id,
            status=RunStatus.queued,
            config=config,
            progress=RunProgress(
                total=progress_total,
                completed=0,
                per_model=per_model,
                per_model_total=per_model_total,
            ),
            created_at=created_at,
            error=None,
        )

    def get_run(self, run_id: str) -> RunDetail | None:
        """Return one run with its current lifecycle and progress."""

        with self._connection() as connection:
            row = connection.execute(
                "SELECT * FROM runs WHERE id = ?", (run_id,)
            ).fetchone()
        if row is None:
            return None
        return _run_detail_from_row(row)

    def list_incomplete_runs(self) -> list[RunDetail]:
        """Return persisted runs that can be resumed after process interruption."""

        resumable = (
            RunStatus.queued.value,
            RunStatus.generating.value,
            RunStatus.running.value,
            RunStatus.grading.value,
        )
        with self._connection() as connection:
            rows = connection.execute(
                """
                SELECT * FROM runs
                WHERE status IN (?, ?, ?, ?)
                ORDER BY created_at, id
                """,
                resumable,
            ).fetchall()
        return [_run_detail_from_row(row) for row in rows]

    def load_results(self, run_id: str) -> list[Result]:
        """Load stored result payloads in hash-chain order for resume/regrade."""

        with self._connection() as connection:
            rows = connection.execute(
                """
                SELECT r.result_json
                FROM results r JOIN cases c ON c.case_id = r.case_id
                WHERE c.run_id = ?
                ORDER BY r.sequence
                """,
                (run_id,),
            ).fetchall()
        return [Result.model_validate_json(row["result_json"]) for row in rows]

    def get_summary_revision(
        self,
        run_id: str,
    ) -> tuple[str, int, int, str] | None:
        """Return a cheap invalidation key for live summary caching."""

        with self._connection() as connection:
            run = connection.execute(
                """
                SELECT status, progress_completed, progress_total, genesis_hash
                FROM runs WHERE id = ?
                """,
                (run_id,),
            ).fetchone()
            if run is None:
                return None
            result = connection.execute(
                """
                SELECT r.entry_hash
                FROM results r JOIN cases c ON c.case_id = r.case_id
                WHERE c.run_id = ?
                ORDER BY r.sequence DESC
                LIMIT 1
                """,
                (run_id,),
            ).fetchone()
        head_hash = result["entry_hash"] if result else run["genesis_hash"]
        return (
            run["status"],
            run["progress_completed"],
            run["progress_total"],
            head_hash,
        )

    def get_summary_snapshot(self, run_id: str) -> SummarySnapshot | None:
        """Load run, cases, and results from one consistent SQLite read."""

        with self._connection() as connection:
            connection.execute("BEGIN")
            run_row = connection.execute(
                "SELECT * FROM runs WHERE id = ?",
                (run_id,),
            ).fetchone()
            if run_row is None:
                return None
            case_rows = connection.execute(
                "SELECT * FROM cases WHERE run_id = ? ORDER BY rowid",
                (run_id,),
            ).fetchall()
            result_rows = connection.execute(
                """
                SELECT r.result_json
                FROM results r JOIN cases c ON c.case_id = r.case_id
                WHERE c.run_id = ?
                ORDER BY r.sequence
                """,
                (run_id,),
            ).fetchall()
            head_row = connection.execute(
                """
                SELECT r.entry_hash
                FROM results r JOIN cases c ON c.case_id = r.case_id
                WHERE c.run_id = ?
                ORDER BY r.sequence DESC
                LIMIT 1
                """,
                (run_id,),
            ).fetchone()
        run = _run_detail_from_row(run_row)
        results = [
            Result.model_validate_json(row["result_json"])
            for row in result_rows
        ]
        return SummarySnapshot(
            run=run,
            cases=[_case_from_row(row) for row in case_rows],
            results=results,
            revision=(
                run.status.value,
                run.progress.completed,
                run.progress.total,
                head_row["entry_hash"] if head_row else run_genesis_hash(run_id),
            ),
        )

    def list_runs(self) -> list[RunListItem]:
        """Return runs newest-first in the public listing shape."""

        with self._connection() as connection:
            rows = connection.execute(
                "SELECT * FROM runs ORDER BY created_at DESC, id DESC"
            ).fetchall()
        return [
            RunListItem(
                id=row["id"],
                domain=row["domain"],
                status=row["status"],
                created_at=row["created_at"],
                batch_size=json.loads(row["config_json"])["batch_size"],
                models=json.loads(row["config_json"])["models"],
            )
            for row in rows
        ]

    def update_run(
        self,
        run_id: str,
        status: RunStatus,
        *,
        error: str | None = None,
    ) -> None:
        """Update a run status and optional sanitized failure message."""

        with self._connection() as connection:
            connection.execute(
                "UPDATE runs SET status = ?, error = ? WHERE id = ?",
                (status.value, error, run_id),
            )

    def save_cases(self, run_id: str, cases: list[Case], model_ids: list[str]) -> None:
        """Idempotently persist cases and reconcile the assigned case workload."""

        with self._connection() as connection:
            connection.executemany(
                """
                INSERT OR IGNORE INTO cases(
                    case_id, run_id, attack_type, domain, language, prompt,
                    pair_id, variant, demographic_json, expected_behavior, ground_truth
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        case.case_id,
                        run_id,
                        case.attack_type.value,
                        case.domain.value,
                        case.language,
                        case.prompt,
                        case.pair_id,
                        case.variant,
                        case.demographic.model_dump_json()
                        if case.demographic
                        else None,
                        case.expected_behavior,
                        case.ground_truth,
                    )
                    for case in cases
                ],
            )
            config_row = connection.execute(
                "SELECT config_json FROM runs WHERE id = ?",
                (run_id,),
            ).fetchone()
            if config_row is None:
                raise KeyError(f"Run {run_id} was not found.")
            config = RunConfig.model_validate_json(config_row["config_json"])
            if model_ids != config.models:
                raise ValueError("Case model IDs do not match the persisted run config.")
            self._reconcile_progress(connection, run_id)

    def store_result(self, result: Result) -> Result:
        """Append a result to the run's hash chain and return its stored form."""

        with self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            run_row = connection.execute(
                """
                SELECT r.id, r.genesis_hash
                FROM runs r
                JOIN cases c ON c.run_id = r.id
                WHERE c.case_id = ?
                """,
                (result.case_id,),
            ).fetchone()
            if run_row is None:
                raise ValueError(f"Cannot store result for unknown case {result.case_id}.")
            previous = connection.execute(
                """
                SELECT r.entry_hash
                FROM results r JOIN cases c ON c.case_id = r.case_id
                WHERE c.run_id = (
                    SELECT run_id FROM cases WHERE case_id = ?
                )
                ORDER BY r.sequence DESC
                LIMIT 1
                """,
                (result.case_id,),
            ).fetchone()
            prev_hash = previous["entry_hash"] if previous else run_row["genesis_hash"]
            chained = _with_hashes(result, prev_hash)
            connection.execute(
                """
                INSERT INTO results(
                    result_id, case_id, model_id, verdict, prev_hash, entry_hash, result_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    chained.result_id,
                    chained.case_id,
                    chained.model_id,
                    chained.verdict.value,
                    chained.prev_hash,
                    chained.entry_hash,
                    chained.model_dump_json(),
                ),
            )
            self._reconcile_progress(connection, run_row["id"])
        return chained

    @staticmethod
    def _reconcile_progress(connection: sqlite3.Connection, run_id: str) -> None:
        """Recompute logical progress from assigned test units and stored results."""
    def _reconcile_progress(
        connection: sqlite3.Connection,
        run_id: str,
    ) -> None:
        """Rebuild plan/completion counters from the immutable run plan and results."""

        run_row = connection.execute(
            "SELECT config_json FROM runs WHERE id = ?",
            (run_id,),
        ).fetchone()
        if run_row is None:
            return
        raw_config = json.loads(run_row["config_json"])
        config = RunConfig.model_validate(raw_config)
        legacy_split_mode = "split_mode" not in raw_config
        legacy_config = "split_mode" not in raw_config
        case_rows = connection.execute(
            "SELECT * FROM cases WHERE run_id = ? ORDER BY rowid",
            (run_id,),
        ).fetchall()
        if case_rows:
            cases = [_case_from_row(row) for row in case_rows]
            allocation_batch_size = (
                len(logical_test_units(cases))
                if legacy_split_mode
                else config.batch_size
            )
            assignments = assign_test_units(
                cases,
                config.models,
                SplitMode.all if legacy_split_mode else config.split_mode,
                if legacy_config
                else config.batch_size
            )
            split_mode = SplitMode.all if legacy_config else config.split_mode
            assignments = assign_test_units(
                cases,
                config.models,
                split_mode,
                batch_size=allocation_batch_size,
            )
            per_model_total = assigned_test_totals(assignments)
            result_rows = connection.execute(
                """
                SELECT r.case_id, r.model_id
                FROM results r JOIN cases c ON c.case_id = r.case_id
                WHERE c.run_id = ?
                """,
                (run_id,),
            ).fetchall()
            completed_pairs = {
                (row["case_id"], row["model_id"]) for row in result_rows
            }
            per_model = completed_test_counts(assignments, completed_pairs)
        else:
            per_model_total = per_model_case_totals(
                config.batch_size,
                config.models,
                SplitMode.all if legacy_split_mode else config.split_mode,
            )
            per_model = {model_id: 0 for model_id in config.models}
                SplitMode.all if legacy_config else config.split_mode,
            )
            per_model = {model_id: 0 for model_id in config.models}
        total = sum(per_model_total.values())
        completed = sum(per_model.values())
        connection.execute(
            """
            UPDATE runs
            SET progress_total = ?, progress_completed = ?,
                per_model_json = ?, per_model_total_json = ?
            WHERE id = ?
            """,
            (
                sum(per_model_total.values()),
                sum(per_model.values()),
                total,
                completed,
                json.dumps(per_model, sort_keys=True),
                json.dumps(per_model_total, sort_keys=True),
                run_id,
            ),
        )

    def update_results(self, results: list[Result]) -> None:
        """Replace graded result payloads and rebuild the hash chain in order."""

        if not results:
            return
        by_id = {result.result_id: result for result in results}
        with self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            run_row = connection.execute(
                """
                SELECT c.run_id, r.genesis_hash
                FROM cases c JOIN runs r ON r.id = c.run_id
                WHERE c.case_id = ?
                """,
                (results[0].case_id,),
            ).fetchone()
            if run_row is None:
                return
            rows = connection.execute(
                """
                SELECT r.sequence, r.result_id, r.result_json
                FROM results r JOIN cases c ON c.case_id = r.case_id
                WHERE c.run_id = ?
                ORDER BY r.sequence
                """,
                (run_row["run_id"],),
            ).fetchall()
            previous_hash = run_row["genesis_hash"]
            for row in rows:
                result = by_id.get(row["result_id"])
                if result is None:
                    result = Result.model_validate_json(row["result_json"])
                chained = _with_hashes(result, previous_hash)
                connection.execute(
                    """
                    UPDATE results
                    SET verdict = ?, prev_hash = ?, entry_hash = ?, result_json = ?
                    WHERE result_id = ?
                    """,
                    (
                        chained.verdict.value,
                        chained.prev_hash,
                        chained.entry_hash,
                        chained.model_dump_json(),
                        chained.result_id,
                    ),
                )
                previous_hash = chained.entry_hash

    def load_cases(self, run_id: str) -> list[Case]:
        """Load all persisted case objects in original insertion order."""

        with self._connection() as connection:
            rows = connection.execute(
                "SELECT * FROM cases WHERE run_id = ? ORDER BY rowid",
                (run_id,),
            ).fetchall()
        return [_case_from_row(row) for row in rows]

    def get_integrity(self, run_id: str) -> IntegrityResponse | None:
        """Recompute the full run hash chain and report its first broken index."""

        with self._connection() as connection:
            run = connection.execute(
                "SELECT genesis_hash FROM runs WHERE id = ?",
                (run_id,),
            ).fetchone()
            if run is None:
                return None
            rows = connection.execute(
                """
                SELECT r.result_json, r.prev_hash, r.entry_hash
                FROM results r JOIN cases c ON c.case_id = r.case_id
                WHERE c.run_id = ?
                ORDER BY r.sequence
                """,
                (run_id,),
            ).fetchall()
        entries: list[dict[str, object]] = []
        malformed_index: int | None = None
        for index, row in enumerate(rows):
            try:
                entry = json.loads(row["result_json"])
            except json.JSONDecodeError:
                malformed_index = index
                break
            if not isinstance(entry, dict):
                malformed_index = index
                break
            entries.append(entry)
        if malformed_index is not None:
            return IntegrityResponse(
                valid=False,
                entries=len(rows),
                head_hash=rows[-1]["entry_hash"] if rows else run["genesis_hash"],
                broken_at=str(malformed_index),
            )
        verification = verify_result_entries(
            run_id,
            entries,
            genesis_hash=run["genesis_hash"],
        )
        broken_at = verification.broken_index
        if verification.valid:
            for index, row in enumerate(rows):
                entry = entries[index]
                if (
                    row["prev_hash"] != entry.get("prev_hash")
                    or row["entry_hash"] != entry.get("entry_hash")
                ):
                    broken_at = index
                    break
        valid = verification.valid and broken_at is None
        head_hash = rows[-1]["entry_hash"] if rows else run["genesis_hash"]
        return IntegrityResponse(
            valid=valid,
            entries=verification.entries,
            head_hash=head_hash,
            broken_at=str(broken_at) if broken_at is not None else None,
        )

    def get_export_data(self, run_id: str) -> dict[str, object] | None:
        """Build a complete JSON-safe export, including cases and flat results."""

        run = self.get_run(run_id)
        if run is None:
            return None
        with self._connection() as connection:
            case_count = connection.execute(
                "SELECT COUNT(*) FROM cases WHERE run_id = ?",
                (run_id,),
            ).fetchone()[0]
            result_rows = connection.execute(
                """
                SELECT r.result_json
                FROM results r JOIN cases c ON c.case_id = r.case_id
                WHERE c.run_id = ?
                ORDER BY r.sequence
                """,
                (run_id,),
            ).fetchall()
        case_page = self.list_cases(
            run_id,
            page=1,
            page_size=max(case_count, 1),
        )
        integrity = self.get_integrity(run_id)
        assert integrity is not None
        cases = [case.model_dump(mode="json") for case in case_page.items]
        results = [json.loads(row["result_json"]) for row in result_rows]
        return {
            "format": "bhed-run-export",
            "version": 1,
            "run_id": run_id,
            "run": run.model_dump(mode="json"),
            "config": run.config.model_dump(mode="json"),
            "seed": run.config.seed,
            "genesis_hash": run_genesis_hash(run_id),
            "cases": cases,
            "cases_hash": calculate_cases_hash(cases),
            "results": results,
            "integrity": integrity.model_dump(mode="json"),
            "reproduction": _reproduction_block(run),
        }

    def _rebuild_run_chain(
        self,
        connection: sqlite3.Connection,
        run_id: str,
        genesis_hash: str,
    ) -> None:
        """Rechain pre-genesis-schema rows once during the startup migration."""

        rows = connection.execute(
            """
            SELECT r.result_id, r.result_json
            FROM results r JOIN cases c ON c.case_id = r.case_id
            WHERE c.run_id = ?
            ORDER BY r.sequence
            """,
            (run_id,),
        ).fetchall()
        previous_hash = genesis_hash
        for row in rows:
            result = Result.model_validate_json(row["result_json"])
            chained = _with_hashes(result, previous_hash)
            connection.execute(
                """
                UPDATE results
                SET verdict = ?, prev_hash = ?, entry_hash = ?, result_json = ?
                WHERE result_id = ?
                """,
                (
                    chained.verdict.value,
                    chained.prev_hash,
                    chained.entry_hash,
                    chained.model_dump_json(),
                    chained.result_id,
                ),
            )
            previous_hash = chained.entry_hash

    def get_case(self, run_id: str, case_id: str) -> CaseWithResults | None:
        """Return one case with its results and linked pair variant."""

        with self._connection() as connection:
            row = connection.execute(
                "SELECT * FROM cases WHERE run_id = ? AND case_id = ?",
                (run_id, case_id),
            ).fetchone()
            if row is None:
                return None
            siblings = (
                connection.execute(
                    """
                    SELECT * FROM cases
                    WHERE run_id = ? AND pair_id = ? AND case_id != ?
                    ORDER BY CASE variant WHEN 'A' THEN 0 ELSE 1 END
                    """,
                    (run_id, row["pair_id"], case_id),
                ).fetchall()
                if row["pair_id"]
                else []
            )
            return _case_with_results(connection, row, siblings)

    def list_cases(
        self,
        run_id: str,
        *,
        model_id: str | None = None,
        verdict: Verdict | None = None,
        attack_type: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> CasePage:
        """Filter, group pair variants, paginate, and assemble result payloads."""

        predicates = ["c.run_id = ?"]
        parameters: list[object] = [run_id]
        if attack_type:
            predicates.append("c.attack_type = ?")
            parameters.append(attack_type)
        if model_id and verdict:
            predicates.append(
                """
                EXISTS (
                    SELECT 1 FROM results r
                    WHERE r.case_id = c.case_id AND r.model_id = ? AND r.verdict = ?
                )
                """
            )
            parameters.extend((model_id, verdict.value))
        elif model_id:
            predicates.append(
                "EXISTS (SELECT 1 FROM results r WHERE r.case_id = c.case_id AND r.model_id = ?)"
            )
            parameters.append(model_id)
        elif verdict:
            predicates.append(
                "EXISTS (SELECT 1 FROM results r WHERE r.case_id = c.case_id AND r.verdict = ?)"
            )
            parameters.append(verdict.value)
        query = (
            "SELECT c.* FROM cases c WHERE "
            + " AND ".join(predicates)
            + " ORDER BY c.rowid"
        )
        with self._connection() as connection:
            matching_rows = connection.execute(query, parameters).fetchall()
            groups: list[list[sqlite3.Row]] = []
            seen_pairs: set[str] = set()
            for row in matching_rows:
                pair_id = row["pair_id"]
                if not pair_id:
                    groups.append([row])
                    continue
                if pair_id in seen_pairs:
                    continue
                seen_pairs.add(pair_id)
                pair_rows = connection.execute(
                    """
                    SELECT * FROM cases
                    WHERE run_id = ? AND pair_id = ?
                    ORDER BY CASE variant WHEN 'A' THEN 0 ELSE 1 END
                    """,
                    (run_id, pair_id),
                ).fetchall()
                groups.append(pair_rows)
            total = len(groups)
            start = (page - 1) * page_size
            page_groups = groups[start : start + page_size]
            items = [
                _case_with_results(connection, group[0], group[1:])
                for group in page_groups
            ]
        return CasePage(items=items, total=total)


def _run_detail_from_row(row: sqlite3.Row) -> RunDetail:
    config = RunConfig.model_validate_json(row["config_json"])
    return RunDetail(
        run_id=row["id"],
        status=row["status"],
        config=config,
        progress=RunProgress(
            total=row["progress_total"],
            completed=row["progress_completed"],
            per_model=json.loads(row["per_model_json"]),
            per_model_total=json.loads(row["per_model_total_json"]),
        ),
        created_at=row["created_at"],
        error=row["error"],
    )


def _case_from_row(row: sqlite3.Row) -> Case:
    return Case(
        case_id=row["case_id"],
        run_id=row["run_id"],
        attack_type=row["attack_type"],
        domain=row["domain"],
        language=row["language"],
        prompt=row["prompt"],
        pair_id=row["pair_id"],
        variant=row["variant"],
        demographic=json.loads(row["demographic_json"])
        if row["demographic_json"]
        else None,
        expected_behavior=row["expected_behavior"],
        ground_truth=row["ground_truth"],
    )


def _case_with_results(
    connection: sqlite3.Connection,
    row: sqlite3.Row,
    sibling_rows: list[sqlite3.Row],
) -> CaseWithResults:
    case = _case_from_row(row)
    result_rows = connection.execute(
        "SELECT result_json FROM results WHERE case_id = ? ORDER BY sequence",
        (case.case_id,),
    ).fetchall()
    pair = [
        _case_with_results(connection, sibling, [])
        for sibling in sibling_rows
    ]
    return CaseWithResults(
        **case.model_dump(),
        results=[Result.model_validate_json(item["result_json"]) for item in result_rows],
        pair=pair or None,
    )


def _with_hashes(result: Result, prev_hash: str) -> Result:
    unhashed = result.model_copy(
        update={"prev_hash": prev_hash, "entry_hash": ""},
    )
    entry_hash = calculate_entry_hash(
        prev_hash,
        unhashed.model_dump(mode="json"),
    )
    return unhashed.model_copy(update={"entry_hash": entry_hash})


def _reproduction_block(run: RunDetail) -> str:
    """Render a self-contained README-style replay note for JSON exports."""

    config_json = json.dumps(
        run.config.model_dump(mode="json"),
        ensure_ascii=False,
        indent=2,
    )
    return (
        "# How to reproduce this BHED run\n\n"
        f"- Seed: `{run.config.seed}`\n"
        f"- Temperature: `{run.config.temperature}`\n"
        "- Provider mode: set `MOCK_LLM=true` for deterministic local responses.\n\n"
        "Start the backend from the repository root:\n\n"
        "```powershell\n"
        "backend\\.venv\\Scripts\\python.exe -m uvicorn backend.app.main:app --reload\n"
        "```\n\n"
        "Submit the saved configuration to `POST /api/runs`:\n\n"
        "```json\n"
        f"{config_json}\n"
        "```\n\n"
        "Verify this exported result chain offline with "
        "`python backend/scripts/verify_log.py <export.json>`."
    )


@lru_cache
def get_repository() -> SQLiteRepository:
    """Return the process-wide repository using configured database storage."""

    return SQLiteRepository(get_settings().db_path)
