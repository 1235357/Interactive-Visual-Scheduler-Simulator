# [Interactive Visual Scheduler Simulator](https://1235357.github.io/Interactive-Visual-Scheduler-Simulator/)

CPS 3250 Operating Systems Final Project · Kean University (Instructor: Dr. Hamza Djigal)  
By **Yanwu Lang** and **Zhentong Ye** · [Live simulator](https://1235357.github.io/Interactive-Visual-Scheduler-Simulator/) · [Project poster (PDF)](Poster_Interactive%20Visual%20Scheduler%20Simulator.pdf) · [Portfolio](https://1235357.github.io/)

A zero-backend browser lab (`docs/index.html`, `docs/script_new.js`, `docs/style_new.css`) for stepping through single-CPU dispatch decisions and heterogeneous multi-VM DAG scheduling.

## Where arrival order and shortest-job-first diverge at `t = 8`

Load the **Basic Example** (`P1` arr `0` burst `5`, `P2` arr `1` burst `3`, `P3` arr `2` burst `8`, `P4` arr `3` burst `6`). Both rules run `P1 (0..5)` and `P2 (5..8)`. At `t = 8`, both `P3` and `P4` are waiting:

![Where Arrival Order and Shortest-Job-First Diverge at t = 8](docs/figures/scheduler-dispatch-contrast.svg)

*Editable diagram: [`docs/figures/scheduler-dispatch-contrast.drawio`](docs/figures/scheduler-dispatch-contrast.drawio).*

- **FCFS (`5.75` mean wait):** Runs `P3 (8..16)` first because `2 < 3`, forcing `P4` to wait behind an 8-unit burst.
- **SJF (`5.25` mean wait):** Runs `P4 (8..14)` first because `6 < 8`, cutting mean waiting time without changing the total `0..22` span.
- **Preemption contrast (`2.0` vs `0.5` mean wait):** Enter `A (arr 0, burst 5)` and `B (arr 1, burst 1)`. Non-preemptive FCFS makes `B` wait 4 units (`mean = 2.0`); preemptive SRTF switches to `B` at `t = 1` (`mean = 0.5`).

## Algorithms & Boundary Rules

| Mode | Rule | Preemptive | Key Dispatch Invariant |
| --- | --- | :---: | --- |
| **FCFS** | First-Come, First-Served | No | Earliest arrival wins ties in queue order |
| **SJF** | Shortest Job First | No | Smallest total burst among ready jobs at dispatch |
| **SRTF** | Shortest Remaining Time First | Yes | Re-evaluates remaining burst on every new arrival |
| **Priority** | Preemptive Priority | Yes | Lower numeric value = higher priority; preempts running job |
| **HRRN** | Highest Response Ratio Next | No | Maximizes `(Waiting + Burst) / Burst` to prevent long-job starvation |
| **RR** | Round Robin (configurable quantum) | Yes | Arrivals up through the slice end enter the queue **before** the interrupted job returns |
| **HEFT / Cloud** | Heterogeneous Earliest Finish Time | Static DAG | Ranks DAG tasks by upward critical-path cost and maps each to earliest-finish VM (compute speed + edge transfer cost) |

## Four Interactive Views & State Persistence

1. **Setup:** Preview `Arrival order` vs `Shortest job first` intervals before stepping, edit custom workloads, or load 4 presets (`Basic`, `CPU-Heavy`, `Bursty Arrivals`, `Priority`).
2. **Simulate:** Step tick-by-tick through the eligible set, active CPU interval, waiting queue chips, Gantt timeline, and per-process wait / turnaround / response table.
3. **Compare:** Run all 6 single-CPU rules side by side on the current process list.
4. **HEFT / Cloud:** Step through multi-VM DAG task ranking and communication-aware VM placement (or launch guided **Teaching Mode** across all tabs).

The CPU workload, selected rule and quantum persist locally under `localStorage["scheduler-simulator-config-v1"]`. The custom DAG and playback position stay in memory.

## Why the last task can run first

Open **HEFT/Cloud** and select **Use Custom DAG** with the five prefilled lines. The separate six-task example keeps your edits intact.

```text
A 12
B 12 A
C 9 A
H 6 A
D 5
```

Select **D 0–5** under the Gantt chart. HEFT considers D last because its upward rank is lowest. On VM1, C waits for A to finish at 10 and for its input to arrive at 12. That leaves room for D at 0–5. VM2 would finish D at 8.33 and VM3 at 24.17. The last task to finish is H at **22**.

Change just the last line to `D 5 A` and run the custom DAG again. Now D needs A’s result. It misses the gap on VM1 and runs on VM3 at 20–24.17. The stripes show idle time on a shared axis. Tab to a task label and press Enter to compare the three placements.

The model divides each weight by the VM’s speed (1, 0.6 or 1.2). Upward rank uses the mean of these durations plus the longest remaining path, with a two-unit transfer estimate per edge. Actual placement charges two units only across VMs. It checks every input and finds the first uninterrupted interval that fits on each VM. Equal ranks follow input order and equal finish times follow VM order. Displayed times are rounded after scheduling.

## Run & Verify Offline

Open `docs/index.html` directly (or `python -m http.server 8000 -d docs`), and run the offline JSDOM test suite from the repository root:

```bash
npm install --no-save --ignore-scripts --no-package-lock jsdom@26.1.0
node --test tests/scheduler.test.cjs
```
