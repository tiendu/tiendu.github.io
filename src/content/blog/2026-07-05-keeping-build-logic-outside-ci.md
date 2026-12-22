---
title: "Keeping Build Logic Outside CI"
date: 2026-07-05
updatedDate: 2026-12-23
description: "Notes on separating reusable build and configuration commands from CI orchestration, and how that can make local debugging easier."
topic: "Engineering Notes"
keywords:
  - "CI/CD"
  - "GitHub Actions"
  - "build automation"
  - "configuration"
  - "Make"
  - "shell scripting"
  - "reproducibility"
urlSlug: "keeping-build-logic-outside-ci"
---

I recently worked with a project where the only reliable way to build and test the software was to push a commit and wait for GitHub Actions.

The workflow could pull a restricted builder image that developers could not access directly. That restriction may have had a valid reason.

I could live with that. What bothered me was having to wait for the same image to find out I'd made a typo in a configuration file.

The workflow knew how to turn a few environment variables into a staging configuration. It also knew which files to edit for production. If I changed the rules, my quickest way to check the result was to push another commit.

I kept wanting to type something like this.

```bash
make config ENV=staging
cat build/staging.json
```

I'd happily wait for the runner to tell me whether the image built. I'd like to catch the typo before I send it anything.

## How the workflow becomes the build system

It usually does not happen all at once.

A workflow starts with something harmless:

```yaml
- run: pytest
```

Then someone adds dependency installation. Then linting. Then version detection. Then container assembly. Then environment-specific substitutions.

Then publishing. Then deployment.

Eventually, the workflow becomes the only place that knows the full sequence.

Consider this small fragment from a hypothetical Python project.

```yaml
- name: Check
  run: |
    ruff check src tests
    mypy src
    python -m pytest tests
```

I can copy those three lines into a terminal. In practice I'll remember the last one, run it a dozen times and forget the other two. When someone adds a fourth check, my shell history will be blissfully unaware of it.

My first change would be to give those lines a name in the repository.

```make
.PHONY: check config

check:
	ruff check src tests
	mypy src
	python -m pytest tests

config:
	python scripts/render_config.py "$(ENV)"
```

Now the workflow can run `make check`. So can I. If a project already has a test command that does this, I'd use it and skip the Makefile altogether.

## The part I actually wanted to debug

Take a service with a public API URL and a feature flag. A small deployment script might edit a template in place, replacing the development URL with the staging URL.

In-place mutation also makes the result depend on execution history. A partially completed run may leave generated files behind.

A retry may operate on already-modified content. One environment may require an additional mutation that another environment does not.

An easy way to see the problem is to render staging, then production, then staging again in the same checkout. If the first replacement removed the development URL, what does the second replacement match?

For this example I'd have a small program read its inputs afresh each time. The environment name selects the output file. The values come from the caller.

```python
import json
import os
import sys
from pathlib import Path

env = sys.argv[1]
if env not in {"staging", "production"}:
    raise SystemExit("expected staging or production")

url = os.environ["PUBLIC_API_URL"].strip()
if not url:
    raise SystemExit("PUBLIC_API_URL is empty")

flag = os.environ["PREVIEW"]
if flag not in {"true", "false"}:
    raise SystemExit("PREVIEW must be true or false")

config = {"apiUrl": url, "preview": flag == "true"}
out = Path("build") / f"{env}.json"
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
```

One detail I like testing here is the string `"false"`. It's a perfectly good nonempty string. Convert it with `bool("false")` and you've just turned the feature on.

I can check the actual file with dummy values.

```bash
export PUBLIC_API_URL=https://staging.example.org
export PREVIEW=false
make config ENV=staging
python -c 'import json; assert json.load(open("build/staging.json"))["preview"] is False'
```

I'd also try a missing variable, a blank URL and a misspelled environment. If rendering fails, the job must stop. An old file can still be sitting in the build directory.

These are ordinary program tests. None of them needs permission to pull the builder image.

## What I leave in the workflow

For a pull request I'd install the project's dependencies, run the checks and exercise the renderer with public test values. Here's the relevant part of a job after checkout and Python setup.

```yaml
- run: python -m pip install -r requirements-dev.txt
- run: make check
- run: make config ENV=staging
  env:
    PUBLIC_API_URL: https://staging.example.org
    PREVIEW: "false"
```

The protected job can select the real environment, obtain credentials and run the same commands with its own inputs. I'd keep secrets out of the public configuration file. The image build can stay on the authorized runner.

I find it useful to draw the boundary roughly here.

| GitHub Actions should own | Repository automation should own |
| --- | --- |
| Triggers | Installation |
| Runner selection | Linting |
| Permissions | Type checking |
| OIDC and secrets | Testing |
| Approval gates | Building |
| Environment selection | Packaging |
| Environment variables and secret injection | Configuration rendering |
| Artifact retention | Configuration validation |
| Protected infrastructure access | Deployment commands, manifests, and validation |

A quick way to check that boundary is to ask what I'd need to change if we moved the job tomorrow. I'd expect to spend time setting up credentials, runner images and approvals. I'd be disappointed if I had to rediscover how the application spells a boolean.

## It still passes on my machine

CI may also use a shallow Git checkout, a non-interactive shell, or a clean machine without the services a developer already has running.

For instance, suppose a packaging script gets the version from `git describe --tags`. My checkout has years of history. A fresh runner might have one commit and no reachable tag. Running the same script in both places makes that difference fairly easy to investigate.

If the build needs the full history, I can ask for it in the checkout step.

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
```

The same reasoning applies to a database I forgot was running on my laptop, or a tool I'd installed globally six months ago. A clean checkout and a fresh virtual environment make useful tests of the instructions I've given the runner.

I still use `actionlint` for the workflow itself. Sometimes I'll use `act` to see how a few steps fit together. Neither can tell me whether the hosted runner has permission to pull that particular image.

For the original configuration problem, though, I want a much shorter debugging loop. Change a line, run the command, open the file.

I can do that quite a few times while I'm waiting for a runner.
