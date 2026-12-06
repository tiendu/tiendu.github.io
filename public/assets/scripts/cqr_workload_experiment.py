#!/usr/bin/env python3
"""Reproducible synthetic workload experiment; no external data needed."""
import argparse
import csv
from pathlib import Path
from statistics import NormalDist

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.animation import FuncAnimation, PillowWriter
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.model_selection import train_test_split

ALPHA = .10
NAMES = ('Gaussian', 'Quantile regression', 'Split conformal', 'CQR')
COLORS = ('#737d89', '#925da6', '#c47c24', '#087e8b')
BINS = (1, 10, 50, 200, 501)
LABELS = ('1–10', '10–50', '50–200', '200–500')


def make_data(n, seed):
    rng = np.random.default_rng(seed)
    size = np.exp(rng.uniform(0, np.log(500), n))
    cpu = rng.choice([2, 4, 8, 16, 32], n)
    memory = cpu * rng.choice([2, 4, 8], n)
    io = rng.uniform(80, 800, n)  # MB/s
    kind = rng.integers(0, 3, n)  # CPU, memory, I/O intensive
    cpu_time = 1.7 * size**.95 / (cpu / 4)**.75
    io_time = 1000 * size / (60 * io)
    pressure = np.maximum(size / memory - 1, 0)
    typical = (3 + cpu_time * np.choose(kind, [1.4, .9, .5])
               + io_time * np.choose(kind, [.5, .7, 3.0])
               + pressure * np.choose(kind, [.5, 9., 1.]))
    sigma = .10 + .10 * np.log1p(size / 5) + .08 * (kind == 1)
    slowdown = (rng.random(n) < .05) * rng.exponential(.8, n)
    runtime = typical * (rng.lognormal(0, sigma) + slowdown)
    return np.column_stack([size, cpu, memory, io, kind]), runtime


def model(X, y, quantile=None):
    kwargs = {'loss': 'squared_error'} if quantile is None else {
        'loss': 'quantile', 'quantile': quantile}
    return HistGradientBoostingRegressor(
        **kwargs, max_iter=160, max_leaf_nodes=24, min_samples_leaf=30,
        learning_rate=.08, early_stopping=False, random_state=0,
    ).fit(X, y)


def conformal_quantile(scores, alpha):
    scores = np.asarray(scores, dtype=float)
    if scores.ndim != 1 or not len(scores) or not np.isfinite(scores).all():
        raise ValueError('Expected nonempty finite one-dimensional scores')
    if not 0 < alpha < 1:
        raise ValueError('alpha must be between zero and one')
    k = int(np.ceil((len(scores) + 1) * (1 - alpha)))
    # The augmented order statistic includes +infinity. Do not clip k to n.
    return float(np.partition(scores, k - 1)[k - 1]) if k <= len(scores) else np.inf


def ordered_bounds(low, high, X):
    a, b = low.predict(X), high.predict(X)
    return np.minimum(a, b), np.maximum(a, b)


def physical_interval(lo, hi):
    # Nonnegative runtimes. Replace any empty interval with a singleton
    # (a conservative superset) rather than silently reversing its endpoints.
    lo, hi = np.maximum(0, lo), np.maximum(0, hi)
    return np.minimum(lo, hi), hi


def metrics(y, lo, hi, alpha=ALPHA):
    width = hi - lo
    return dict(coverage=float(np.mean((lo <= y) & (y <= hi))),
                width=float(np.mean(width)),
                interval_score=float(np.mean(width + 2 / alpha * (
                    np.maximum(lo - y, 0) + np.maximum(y - hi, 0)))))


def write_csv(path, rows):
    with path.open('w', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


def save(fig, out, name):
    fig.savefig(out / (name + '.png'), dpi=145, bbox_inches='tight', facecolor='white')
    plt.close(fig)


def run(out, seed=42, n=12000, gifs=True):
    out.mkdir(parents=True, exist_ok=True)
    X, y = make_data(n, seed)
    Xt, X_test, yt, y_test = train_test_split(X, y, test_size=.2, random_state=seed)
    X_train, X_cal, y_train, y_cal = train_test_split(Xt, yt, test_size=.25, random_state=seed)
    mean = model(X_train, y_train)
    low = model(X_train, y_train, ALPHA / 2)
    high = model(X_train, y_train, 1 - ALPHA / 2)
    residual = y_cal - mean.predict(X_cal)
    sd = np.std(residual, ddof=1)
    gaussian_width = NormalDist().inv_cdf(1 - ALPHA / 2) * sd
    fixed_width = conformal_quantile(np.abs(residual), ALPHA)
    lc, hc = ordered_bounds(low, high, X_cal)
    qhat = conformal_quantile(np.maximum(lc - y_cal, y_cal - hc), ALPHA)

    def intervals(X_new):
        mu = mean.predict(X_new)
        lo, hi = ordered_bounds(low, high, X_new)
        raw = [(mu-gaussian_width, mu+gaussian_width), (lo, hi),
               (mu-fixed_width, mu+fixed_width), (lo-qhat, hi+qhat)]
        return [physical_interval(a, b) for a, b in raw]

    bands = intervals(X_test)
    size = X_test[:, 0]
    masks = [(size >= a) & (size < b) for a, b in zip(BINS[:-1], BINS[1:])]
    rows = []
    for name, (lo, hi) in zip(NAMES, bands):
        for group, mask in [('all', np.ones(len(size), dtype=bool)), *zip(LABELS, masks)]:
            rows.append(dict(method=name, size_gb=group, n=int(mask.sum()), **metrics(y_test[mask], lo[mask], hi[mask])))
    write_csv(out / 'cqr_workload_metrics.csv', rows)
    print(f'train/calibration/test: {len(y_train)}/{len(y_cal)}/{len(y_test)}')
    print(f'residual SD={sd:.3f}, fixed half-width={fixed_width:.3f}, CQR correction={qhat:.3f}')
    for r in rows:
        if r['size_gb'] == 'all':
            print(r)
    plt.rcParams.update({'font.size': 10, 'axes.spines.top': False, 'axes.spines.right': False,
                         'axes.grid': True, 'grid.alpha': .20, 'figure.facecolor': 'white'})

    fig, ax = plt.subplots(figsize=(8, 4.6))
    for i, name in enumerate(('CPU-intensive', 'Memory-intensive', 'I/O-intensive')):
        m = X_test[:, 4] == i
        ax.scatter(size[m], y_test[m], s=9, alpha=.35, label=name)
    ax.set(xscale='log', yscale='log', xlabel='Input size (GB, log scale)',
           ylabel='Runtime (minutes, log scale)', title='Synthetic workloads: runtime varies even at the same input size')
    ax.legend(frameon=False)
    save(fig, out, 'cqr_runtime_distribution')

    # Controlled profile: predictions only, not mismatched test observations.
    grid = np.geomspace(1, 500, 220)
    profile = np.column_stack([grid, np.full_like(grid, 8), np.full_like(grid, 32),
                               np.full_like(grid, 300), np.ones_like(grid)])
    prof_bands = intervals(profile)
    fig, axes = plt.subplots(1, 2, figsize=(9, 4.4), sharey=True)
    for ax, i in zip(axes, (2, 3)):
        lo, hi = prof_bands[i]
        ax.fill_between(grid, lo, hi, color=COLORS[i], alpha=.25, label='90% target interval')
        ax.plot(grid, mean.predict(profile), color='#344052', lw=1.3, label='Mean model')
        ax.set(xscale='log', xlabel='Input size (GB)', title=NAMES[i])
        ax.legend(frameon=False, loc='upper left', fontsize=8)
    axes[0].set_ylabel('Runtime (minutes)')
    fig.suptitle('One profile: 8 CPUs, 32 GB RAM, 300 MB/s, memory-intensive')
    fig.tight_layout()
    save(fig, out, 'cqr_runtime_intervals')

    for key, title, ylabel in [('coverage', 'Coverage by workload size', 'Test coverage (%)'),
                                ('width', 'Interval width by workload size', 'Mean width (minutes)')]:
        fig, ax = plt.subplots(figsize=(8, 4.5))
        x = np.arange(len(masks))
        for i, name in enumerate(NAMES):
            vals = [r[key] for r in rows if r['method'] == name and r['size_gb'] != 'all']
            ax.bar(x+(i-1.5)*.19, np.array(vals)*(100 if key == 'coverage' else 1),
                   width=.18, color=COLORS[i], label=name)
        ax.set(xticks=x, xticklabels=LABELS, xlabel='Input size (GB)', ylabel=ylabel, title=title)
        if key == 'coverage':
            ax.axhline(90, color='#344052', ls='--', lw=1, label='90% target')
            ax.set_ylim(0, 105)
        ax.legend(frameon=False, fontsize=8, ncol=3, loc='upper center',
                  bbox_to_anchor=(.5, -.22))
        fig.tight_layout()
        save(fig, out, 'cqr_runtime_' + key)

    # One-sided bounds target alpha upper-tail misses, not alpha/2.
    timeout_rows = []
    for a in (.20, .10, .05, .01):
        upper_model = model(X_train, y_train, 1-a)
        fixed = np.maximum(0, mean.predict(X_test)+conformal_quantile(residual, a))
        adaptive = np.maximum(0, upper_model.predict(X_test)+conformal_quantile(y_cal-upper_model.predict(X_cal), a))
        for name, upper in [('Fixed upper bound', fixed), ('Adaptive upper bound', adaptive)]:
            timeout_rows.append(dict(method=name, target_timeout=a, actual_timeout=float(np.mean(y_test>upper)),
                                     unused_minutes=float(np.mean(np.maximum(upper-y_test, 0)))))
    write_csv(out / 'cqr_timeout_metrics.csv', timeout_rows)
    fig, ax = plt.subplots(figsize=(7.8, 4.5))
    for name, color in [('Fixed upper bound', COLORS[2]), ('Adaptive upper bound', COLORS[3])]:
        vals = [r for r in timeout_rows if r['method'] == name]
        ax.plot([100*r['actual_timeout'] for r in vals], [r['unused_minutes'] for r in vals],
                'o-', color=color, label=name)
        for r in vals:
            ax.annotate(f'{100*r["target_timeout"]:.0f}%', (100*r['actual_timeout'], r['unused_minutes']),
                        xytext=(4, 5), textcoords='offset points', fontsize=8)
    ax.set(xlabel='Observed premature timeouts (%)', ylabel='Mean unused allowance (minutes/job)',
           title='One-sided bounds: timeout vs. allowance trade-off')
    ax.legend(frameon=False)
    save(fig, out, 'cqr_timeout_tradeoff')

    if gifs:
        order = np.argsort(size)
        window = max(20, int(len(size)*.12))
        starts = np.linspace(0, len(size)-window, 36, dtype=int)
        centers, cover, widths = [], [[], []], [[], []]
        for start in starts:
            idx = order[start:start+window]
            centers.append(np.median(size[idx]))
            for j, i in enumerate((2, 3)):
                lo, hi = bands[i]
                m = metrics(y_test[idx], lo[idx], hi[idx])
                cover[j].append(m['coverage']*100)
                widths[j].append(m['width'])
        fig, axes = plt.subplots(2, 1, figsize=(7.6, 5.2), sharex=True)
        fig.subplots_adjust(left=.14, right=.96, bottom=.11, top=.82, hspace=.24)
        fig.suptitle('Sliding window over held-out jobs', y=.97)
        detail = fig.text(.5, .885, '', ha='center', fontsize=10)
        for ax, vals, ylabel in zip(axes, (cover, widths), ('Coverage (%)', 'Mean width (min)')):
            for j, i in enumerate((2, 3)):
                ax.plot(centers, vals[j], color=COLORS[i], lw=2, label=NAMES[i])
            ax.set(xscale='log', xlim=(1, 500), ylabel=ylabel)
        axes[0].axhline(90, color='#344052', ls='--', lw=1)
        axes[0].set_ylim(0, 105)
        axes[0].legend(frameon=False, loc='lower left', ncol=2, fontsize=8)
        axes[1].set(xlabel='Median input size in window (GB)', ylim=(0, max(max(w) for w in widths)*1.12))
        markers = [ax.axvline(centers[0], color='#344052', alpha=.6, ls=':') for ax in axes]
        dots = [ax.plot([], [], 'o', color=COLORS[i], ms=5)[0] for ax in axes for i in (2, 3)]
        def sweep(frame):
            k = min(frame, len(starts)-1)
            idx = order[starts[k]:starts[k]+window]
            detail.set_text(f'{size[idx].min():.1f}–{size[idx].max():.1f} GB | {window} jobs | coverage: {cover[0][k]:.1f}% vs {cover[1][k]:.1f}%')
            for marker in markers:
                marker.set_xdata([centers[k], centers[k]])
            for dot, vals in zip(dots, [*cover, *widths]):
                dot.set_data([centers[k]], [vals[k]])
        FuncAnimation(fig, sweep, frames=len(starts)+7, interval=180).save(
            out / 'cqr_workload_coverage.gif', writer=PillowWriter(fps=6), dpi=100)
        plt.close(fig)

        # Actual correction on a fixed profile; frames interpolate only for illustration.
        lo, hi = ordered_bounds(low, high, profile)
        # Use one exact 5 GB input, keeping every other feature fixed.
        example = np.array([[5., 8., 32., 300., 1.]])
        raw_a, raw_b = ordered_bounds(low, high, example)
        raw_a, raw_b = float(raw_a[0]), float(raw_b[0])
        before_a, before_b = physical_interval(raw_a, raw_b)
        after_a, after_b = physical_interval(raw_a-qhat, raw_b+qhat)
        left, right = min(before_a, after_a), max(before_b, after_b)
        pad = max((right-left)*.22, .75)
        fig, (ax, zoom) = plt.subplots(2, 1, figsize=(8, 6.4),
                                      gridspec_kw={'height_ratios': [2, 1]})
        fig.subplots_adjust(left=.15, right=.96, bottom=.10, top=.86, hspace=.48)
        fig.suptitle('Quantile regression → conformal calibration', y=.97)
        detail = fig.text(.5, .91, '', ha='center', fontsize=10)
        mu = mean.predict(profile)
        final_lo, final_hi = prof_bands[3]
        region = grid <= 40
        ymax = max(hi[region].max(), final_hi[region].max(), mu[region].max())*1.18

        def calibrate(frame):
            fraction = np.clip((frame-7)/22, 0, 1)
            delta = fraction*qhat
            ax.clear()
            a, b = physical_interval(lo-delta, hi+delta)
            ax.fill_between(grid, a, b, color=COLORS[3], alpha=.28, label='Current interval')
            ax.plot(grid, np.maximum(lo, 0), '--', color=COLORS[1], lw=1, label='Raw quantiles')
            ax.plot(grid, np.maximum(hi, 0), '--', color=COLORS[1], lw=1)
            ax.plot(grid, mu, color='#344052', lw=1.2, label='Mean model')
            ax.axvline(5, color='#344052', ls=':', lw=1.2, label='5 GB example')
            ax.set(xscale='log', xlim=(1, 40), ylim=(0, ymax), xlabel='Input size (GB)', ylabel='Runtime (minutes)')
            ax.legend(frameon=False, loc='upper left', fontsize=8, ncol=2)
            zoom.clear()
            c, d = physical_interval(raw_a-delta, raw_b+delta)
            for y_pos, start, end, color in [(1, before_a, before_b, COLORS[1]),
                                              (0, c, d, COLORS[3])]:
                zoom.hlines(y_pos, start, end, lw=6, color=color, alpha=.8)
                zoom.plot([start, end], [y_pos, y_pos], '|', color=color, ms=15, mew=2)
                zoom.text(start, y_pos+.19, f'{start:.2f}', ha='center', fontsize=9)
                zoom.text(end, y_pos+.19, f'{end:.2f}', ha='center', fontsize=9)
            for x in (before_a, before_b):
                zoom.axvline(x, color=COLORS[1], ls=':', alpha=.55)
            zoom.set(xlim=(left-pad, right+pad), ylim=(-.45, 1.6), yticks=[0, 1],
                     yticklabels=['Current', 'Raw'], xlabel='Runtime (minutes)',
                     title='Zoom: one 5 GB memory-intensive job, same resources')
            zoom.grid(axis='y', visible=False)
            stage = 'Raw quantiles' if fraction == 0 else ('Calibrated interval' if fraction == 1 else 'Applying correction')
            detail.set_text(f'{stage} | correction: {delta:+.2f} of {qhat:+.2f} min per boundary')

        FuncAnimation(fig, calibrate, frames=42, interval=150).save(
            out / 'cqr_workload_calibration.gif', writer=PillowWriter(fps=7), dpi=100)
        plt.close(fig)
    return rows, timeout_rows


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=Path('cqr-output'))
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--samples', type=int, default=12000)
    parser.add_argument('--no-gifs', action='store_true')
    args = parser.parse_args()
    if args.samples < 2000:
        parser.error('use at least 2000 samples')
    run(args.out, args.seed, args.samples, not args.no_gifs)
