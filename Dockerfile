# Local disposable test environment only. Requires network/package access on build.
FROM postgres:16-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-16-pgtap && rm -rf /var/lib/apt/lists/*
