.PHONY: install test run

install:
	python -m pip install -r backend/requirements.txt

test:
	python -m pytest backend/tests

run:
	python -m uvicorn backend.app.main:app --reload
