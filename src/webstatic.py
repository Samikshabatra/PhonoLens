"""Static files for the web app, served with `Cache-Control: no-cache`.

Browsers then revalidate (ETag / Last-Modified) on every load instead of reusing an old copy, so
an updated index.html never points at JavaScript files that no longer exist.
"""
from fastapi.staticfiles import StaticFiles


class NoCacheStaticFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache"
        return response
