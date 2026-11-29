FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

EXPOSE 5000
# Mặc định chạy production bằng gunicorn; docker-compose ghi đè bằng flask run khi dev
CMD ["sh", "-c", "flask db upgrade && gunicorn -b 0.0.0.0:5000 -w 2 wsgi:app"]
