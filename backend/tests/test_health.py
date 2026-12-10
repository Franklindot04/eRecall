import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app, create_app

DEFAULT_ORIGIN = "http://127.0.0.1:3000"

client = TestClient(app)


def test_health_returns_ok() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_cors_allows_default_origin() -> None:
    response = client.get("/health", headers={"Origin": DEFAULT_ORIGIN})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == DEFAULT_ORIGIN


def test_cors_preflight_allows_default_origin() -> None:
    response = client.options(
        "/health",
        headers={"Origin": DEFAULT_ORIGIN, "Access-Control-Request-Method": "GET"},
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == DEFAULT_ORIGIN


def test_cors_rejects_unknown_origin() -> None:
    response = client.get("/health", headers={"Origin": "http://127.0.0.1:4000"})

    assert "access-control-allow-origin" not in response.headers


def test_cors_origins_read_from_comma_separated_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ERECALL_CORS_ORIGINS", "http://127.0.0.1:3000, http://127.0.0.1:3001")

    settings = Settings()

    assert settings.cors_origins == ["http://127.0.0.1:3000", "http://127.0.0.1:3001"]
    response = TestClient(create_app(settings)).get(
        "/health", headers={"Origin": "http://127.0.0.1:3001"}
    )
    assert response.headers["access-control-allow-origin"] == "http://127.0.0.1:3001"
