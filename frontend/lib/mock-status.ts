/** Read mock-mode flags from backend run and health responses. */
export function hasMockFlag(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;

  const record = value as Record<string, unknown>;
  if (record.mock === true || record.mock_llm === true) return true;

  return hasMockFlag(record.config);
}

/** Treat run, health, or client mock mode as simulated data. */
export function isMockData(
  run: unknown,
  health: unknown,
  clientMock: boolean,
): boolean {
  return clientMock || hasMockFlag(run) || hasMockFlag(health);
}

/** Mock runs must not be presented with evidence-ranking claims. */
export function showEvaluationClaims(isMock: boolean): boolean {
  return !isMock;
}
