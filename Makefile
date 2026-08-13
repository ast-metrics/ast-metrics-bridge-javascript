.PHONY: help test lint check pack smoke

NODE ?= node
NPM ?= npm

help:
	@echo "Available targets:"
	@echo "  test   - Run the test suite"
	@echo "  lint   - Check the syntax of every JavaScript file"
	@echo "  check  - lint, then test"
	@echo "  pack   - Show what would be published to npm"
	@echo "  smoke  - Download the analyzer in a throwaway cache and run it"

test:
	@$(NODE) --test

lint:
	@find bin lib scripts test -name '*.js' -print0 \
		| xargs -0 -n1 $(NODE) --check
	@echo "Syntax OK."

check: lint test

pack:
	@$(NPM) pack --dry-run

# Exercises the part the suite cannot: a real download from GitHub, then a real
# run. Uses a throwaway cache, so it downloads every time.
smoke:
	@AST_METRICS_CACHE_DIR=$$(mktemp -d) $(NODE) bin/ast-metrics.js version
