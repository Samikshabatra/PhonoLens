from fastapi import FastAPI
from fastapi.testclient import TestClient


def test_web_files_are_revalidated(tmp_path):
    from webstatic import NoCacheStaticFiles
    (tmp_path / "index.html").write_text("<p>hi</p>", encoding="utf-8")
    app = FastAPI()
    app.mount("/", NoCacheStaticFiles(directory=str(tmp_path), html=True), name="web")
    r = TestClient(app).get("/")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-cache"
