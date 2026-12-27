# The family server (tools/family.py) as a container: docs/familien-server.md, "Als Container".
# Runs with a read-only file system; only /data, /tmp and /app/dist-lan (rebuilt at every start) are written to.
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 CLAUDERED_DB=/data/claudered.db

WORKDIR /app
COPY --chown=1000:1000 index.html ./
COPY --chown=1000:1000 src/ src/
COPY --chown=1000:1000 tools/ tools/
RUN mkdir -p /app/dist-lan /data && chown 1000:1000 /app/dist-lan /data

USER 1000:1000
EXPOSE 8784

# /api/hits reads the database. ProxyHandler({}): never through a proxy from the environment
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
  CMD ["python3", "-c", "import urllib.request as r; r.build_opener(r.ProxyHandler({})).open('http://127.0.0.1:8784/api/hits', timeout=4).read()"]

CMD ["python3", "tools/family.py"]
