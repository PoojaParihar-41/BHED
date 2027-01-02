"""Smoke tests for the initial public FastAPI endpoints."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    """Start and stop the application lifespan around API smoke tests."""

    with TestClient(app) as test_client:
        yield test_client


def test_health_endpoint(client: TestClient) -> None:
    """Health exposes liveness and the active provider mode."""

    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "mock_llm": app.state.settings.mock_llm,
    }


def test_models_endpoint_matches_contract(client: TestClient) -> None:
    """Models endpoint returns typed model records."""

    response = client.get("/api/models")
    assert response.status_code == 200
    models = response.json()
    assert len(models) >= 2
    assert all(
        {"model_id", "provider", "label", "is_target"} <= model.keys()
        for model in models
    )


def test_openapi_includes_domain_schemas(client: TestClient) -> None:
    """Swagger's schema panel includes the full current object vocabulary."""

    schemas = client.get("/openapi.json").json()["components"]["schemas"]
    assert {"Case", "Result", "Patch", "RunSummary", "ErrorResponse"} <= schemas.keys()


def test_unknown_route_uses_error_envelope(client: TestClient) -> None:
    """Unknown routes use the same stable error envelope as API failures."""

    response = client.get("/api/not-a-route")
    assert response.status_code == 404
    assert response.json() == {
        "error": {
            "code": "http_error",
            "message": "Not Found",
        }
    }
