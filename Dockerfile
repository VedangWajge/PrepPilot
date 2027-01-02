# PrepPilot job tracker, for hosting (see docs/hosting.md). Build from the repository root:
#   docker build -t preppilot .
# Stage 1 builds the React app; stage 2 is the Python backend that serves it.

FROM node:20-slim AS frontend
WORKDIR /build
COPY job-tracker/frontend/package.json job-tracker/frontend/package-lock.json ./
RUN npm ci
COPY job-tracker/frontend/ ./
RUN npm run build

FROM python:3.15-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1
WORKDIR /app/job-tracker/backend
COPY job-tracker/backend/requirements.txt ./
RUN pip install -r requirements.txt
COPY job-tracker/backend/ ./
COPY --from=frontend /build/dist /app/job-tracker/frontend/dist
# The Gmail reader script, which the site offers to new people (app/onboarding.py).
COPY job-tracker/apps-script/Code.js /app/job-tracker/apps-script/Code.js

# No secrets are baked in: everything comes from the host's environment settings at run time.
# The container's disk is throwaway; the data lives in the Postgres database (DATABASE_URL).
RUN useradd --system --create-home preppilot && mkdir -p /tmp/preppilot \
    && chown preppilot /tmp/preppilot
USER preppilot
ENV PREPPILOT_DATA_DIR=/tmp/preppilot PORT=10000
EXPOSE 10000
CMD ["python", "-m", "app"]
