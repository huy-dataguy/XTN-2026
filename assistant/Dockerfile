FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /srv/assistant

COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir "uv>=0.5" && uv sync --frozen --no-dev

COPY app ./app
COPY contracts ./contracts

ENV PATH="/srv/assistant/.venv/bin:${PATH}"

EXPOSE 8300
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8300/health/ready', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8300"]
