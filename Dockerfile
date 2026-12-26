# syntax=docker/dockerfile:1
FROM python:3.12-slim AS build
WORKDIR /src
COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-cache-dir --prefix=/install .

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 \
    LAYERDECK_DATA_DIR=/data \
    LAYERDECK_PORT=8080
RUN useradd --system --uid 10001 --home-dir /data layerdeck && mkdir -p /data && chown layerdeck /data
COPY --from=build /install /usr/local
USER layerdeck
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request,os;urllib.request.urlopen('http://127.0.0.1:%s/api/health' % os.environ.get('LAYERDECK_PORT','8080'), timeout=4)" || exit 1
ENTRYPOINT ["layerdeck"]
