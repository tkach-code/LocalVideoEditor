# Repository Guidelines

## Project structure

Start with `task.txt`, the research brief for a browser-based video editor that processes source media on the user's device. The workspace is at the research stage. Place first-pass contributions in `research/` using the filenames specified in the brief.

| Planned artifact | What belongs there |
| --- | --- |
| `brief.md` | User scenario, prototype scope, success criteria, and open questions |
| `architecture.md` | Data flow, timeline model, design decisions, and evidence that would change them |
| `experiments.md` | Fixture generation, reproducible procedures, verification steps, and run records |
| `measurements.csv` | Observed measurements, one operation per row |
| `backlog.md` | Ordered milestones, dependencies, deliverables, and completion criteria |

Give each technical conclusion one primary location and link to it from related artifacts. Keep the measurements file header-only until an experiment produces data.

## Running and validating experiments

Build and test commands have yet to be established. When adding a runnable experiment, document the exact command, input-generation recipe, and expected result in `research/experiments.md`. Record the implementation version, browser version, OS, hardware, and cache state with each run.

Use the one-hour recording as the reference case. Removing `[00:23:10, 00:23:20)` should yield a timeline of `00:59:50`. Check that playback resumes at source time `00:23:20` and that undo restores the original sequence. Measure timeline responsiveness, preview continuity, and export completion separately. Verify exported frame order and audio-marker position with an independent tool.

## Documentation and review

Label significant claims as documented behavior, engineering estimates, or observed results. Link observed results to the run artifact. For library, API, or CLI questions, use Context7 to resolve the library ID unless supplied, then query its documentation for each distinct concept. Cite official documentation and record the version or consultation date.

In a change description, identify the research question addressed and link to the artifact that answers it. For measurement changes, include the run ID so reviewers can trace the result to its inputs and conditions.
