#!/bin/sh
set -e

python -m app.bootstrap
exec gunicorn -w 2 --threads 8 --timeout 30 -b 0.0.0.0:5000 wsgi:app
