FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DATABASE_URL=sqlite:////data/garagebol.db
WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Optional local speech engine. Off by default so the image stays small and startup never downloads a model.
ARG INSTALL_LOCAL_STT=false
RUN if [ "$INSTALL_LOCAL_STT" = "true" ]; then pip install --no-cache-dir faster-whisper; fi

COPY app ./app
# Non-root user; /data is the persistent SQLite volume
RUN useradd --create-home appuser && mkdir /data && chown appuser /data
USER appuser

EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=2).status==200 else 1)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
