export TAG ?= latest
PROD = docker compose -f compose.yaml
DEV = $(PROD) -f compose.dev.yaml
BAKE = docker buildx bake -f compose.yaml --set editor.platform=linux/amd64 --set editor.platform=linux/arm64
BAKE_DEV = $(BAKE) -f compose.dev.yaml

.PHONY: dev prod down build build-dev build-prod push push-dev push-prod

dev:
	$(DEV) up --build --watch

prod:
	$(PROD) up --build -d

down:
	$(PROD) down

build: build-dev build-prod

build-dev:
	$(BAKE_DEV) --load editor

build-prod:
	$(BAKE) --load editor

push: push-dev push-prod

push-dev:
	$(BAKE_DEV) --push editor

push-prod:
	$(BAKE) --push editor
