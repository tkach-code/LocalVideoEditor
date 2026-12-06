export TAG ?= latest
PROD = docker compose -f compose.yaml
DEV = $(PROD) -f compose.dev.yaml

.PHONY: dev prod down build build-dev build-prod push push-dev push-prod

dev:
	$(DEV) up --build --watch

prod:
	$(PROD) up --build -d

down:
	$(PROD) down

build: build-dev build-prod

build-dev:
	$(DEV) build

build-prod:
	$(PROD) build

push: push-dev push-prod

push-dev:
	$(DEV) push

push-prod:
	$(PROD) push
