# Attorney.AI backend: one container for FastAPI + the statute search index.
#
# Build (from the backend/ folder):   docker build -t attorneyai-backend .
# Run locally to test:                docker run --env-file <your env file> -p 8000:8000 attorneyai-backend
#
# Secrets are NEVER baked in. .env files are excluded by .dockerignore; every key
# comes from the host's environment settings at run time (see deploy/ENV_KEYS.md).

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HF_HOME=/opt/hf \
    NLTK_DATA=/opt/nltk_data \
    FASTEMBED_CACHE_PATH=/opt/fastembed \
    UPLOAD_ROOT=/data/uploads

# libgomp1: onnxruntime / ctranslate2 / torch need OpenMP. libsndfile1: soundfile.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1 libsndfile1 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# CPU-only torch FIRST. Without this, sentence-transformers pulls the CUDA build
# (several GB) that a CPU server can never use.
RUN pip install torch==2.11.0 --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt .
# sentence-transformers / transformers are not in requirements.txt (they arrive
# through langchain-huggingface); pinned here to the versions the dev venv runs.
RUN pip install -r requirements.txt sentence-transformers==3.0.1 transformers==4.57.6

# Download the models at BUILD time, so the server never fetches them on its
# first request (e5 alone is ~1.1 GB and took ~47 s to load on a laptop).
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('intfloat/multilingual-e5-base', device='cpu')" \
 && python -c "from fastembed import TextEmbedding; TextEmbedding('BAAI/bge-small-en-v1.5')" \
 && python -c "import nltk; nltk.download('punkt_tab', download_dir='/opt/nltk_data', quiet=True)"

# Run as a normal user, not root. Files are copied in already owned by it:
# a `chown -R` afterwards would duplicate the ~1 GB index in a second layer.
RUN useradd --create-home --uid 1000 appuser \
 && mkdir -p /data/uploads \
 && chown appuser:appuser /app /data /data/uploads

# Application code + the statute/judgment search index (chroma_data, ~1 GB) +
# the source PDFs that citation links open (knowledge_base, ~62 MB).
# Chroma needs write access (SQLite lock file); writes are lost on restart.
COPY --chown=appuser:appuser app ./app
COPY --chown=appuser:appuser scripts ./scripts
COPY --chown=appuser:appuser chroma_data ./chroma_data
COPY --chown=appuser:appuser knowledge_base ./knowledge_base

# /data/uploads holds uploaded and generated files. Mount persistent storage at
# /data on the host, or uploads disappear when the container restarts.
USER appuser

EXPOSE 8000

# ONE worker: the demo runs schedulers in-process (no Redis lock needed), and a
# second worker would double the ~1.2 GB memory the search models take.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--proxy-headers"]
