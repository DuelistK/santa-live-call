# SantaRing LiveKit AI Agent — Railway / Linux 클라우드 상시 운영용 Dockerfile
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    OTEL_SDK_DISABLED=true \
    HF_HOME=/app/.cache/huggingface

# Silero VAD / ONNX / HTTPS 루트 인증서 런타임 의존성
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --upgrade pip && pip install -r requirements.txt

COPY agent.py ./

# 비루트 계정으로 전환한 뒤 모델 다운로드 (런타임 권한·캐시 경로 100% 일치)
RUN useradd --create-home --shell /bin/bash appuser \
    && mkdir -p /app/.cache/huggingface \
    && chown -R appuser:appuser /app
USER appuser

# 빌드 시점에 Silero VAD · Turn Detector 모델 파일을 이미지에 미리 포함 (콜드 스타트 0초)
RUN python agent.py download-files

# 프로덕션 워커 모드로 24시간 실행 (LiveKit Cloud에 자동 등록 및 헬스체크 응답)
CMD ["python", "agent.py", "start"]
