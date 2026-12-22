"""Smoke tests for the initial public FastAPI endpoints."""

from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def test_health_endpoint() -> None:
    """Health endpoint responds with an affirmative status."""

    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_models_endpoint_matches_contract() -> None:
    """Models endpoint returns typed model records."""

    response = client.get("/api/models")
    assert response.status_code == 200
    models = response.json()
    assert len(models) >= 2
    assert all(
        {"model_id", "provider", "label", "is_target"} <= model.keys()
        for model in models
    )


def test_openapi_includes_domain_schemas() -> None:
    """Swagger's schema panel includes the full current object vocabulary."""

    schemas = client.get("/openapi.json").json()["components"]["schemas"]
    assert {"Case", "Result", "Patch", "RunSummary", "ErrorResponse"} <= schemas.keys()
