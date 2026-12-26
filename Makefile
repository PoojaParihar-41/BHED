.PHONY: install test run

install:
	python -m pip install -r backend/requirements.txt

test:
	python -m pytest --cov=backend.app --cov-report=term-missing backend

run:
	python -m uvicorn backend.app.main:app --reload
