import pytest
from app.services.streaming import parse_range_header


def test_parse_range_header():
    assert parse_range_header(None, 1000) == (0, 999)
    assert parse_range_header("bytes=0-", 1000) == (0, 999)
    assert parse_range_header("bytes=100-199", 1000) == (100, 199)
    assert parse_range_header("bytes=500-5000", 1000) == (500, 999)
    assert parse_range_header("bytes=-200", 1000) == (800, 999)


@pytest.mark.asyncio
async def test_health_endpoint():
    from httpx import ASGITransport, AsyncClient
    from app.main import app

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        res = await client.get("/api/health")
        assert res.status_code == 200
        assert res.json()["status"] == "ok"
