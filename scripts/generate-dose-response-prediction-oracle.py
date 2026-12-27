"""Independent local-Jacobian forward prediction references for 4PL/5PL.

Run from the repository root with Python and SciPy. All inputs are synthetic.
No Graphitix numerical code or archived/displayed curves are imported.
"""
import json
from pathlib import Path

import numpy as np
from scipy.optimize import brentq, least_squares
from scipy.special import expit, log_expit
from scipy.stats import t


def equation(parameters, x, raw_concentration):
    bottom, top, location, hill = parameters[:4]
    asymmetry = parameters[4] if len(parameters) == 5 else 1.0
    x = np.asarray(x, dtype=float)
    if raw_concentration:
        log_x = np.full_like(x, -np.inf)
        np.log10(x, out=log_x, where=x > 0)
    else:
        log_x = x
    z = np.log(10.0) * (log_x - location) * hill
    log_q = log_expit(z)
    q = np.exp(asymmetry * log_q)
    y = bottom + (top - bottom) * q
    derivative = (top - bottom) * asymmetry * q * expit(-z) * np.log(10.0)
    slope = np.zeros_like(derivative)
    finite = np.isfinite(log_x)
    np.multiply(derivative, log_x - location, out=slope, where=finite)
    columns = [1 - q, q, -derivative * hill, slope]
    if len(parameters) == 5:
        asym = np.zeros_like(q)
        np.multiply((top - bottom) * q, log_q, out=asym, where=np.isfinite(log_q))
        columns.append(asym)
    return y, np.column_stack(columns)


def inverse_reference(parameters, covariance, variance, df, target, level, count, raw_concentration):
    """Independent root witnesses in physical log-X, not the production q solver."""
    critical = t.ppf(.5 + level / 200, df)
    bottom, top, location, hill = parameters[:4]
    asymmetry = parameters[4] if len(parameters) == 5 else 1.0

    def residual(log_x):
        prediction, gradient = equation(parameters, np.asarray(log_x), False)
        mean_var = np.einsum("...i,ij,...j->...", gradient, covariance, gradient)
        return (prediction - target)**2 - critical**2 * (mean_var + (0 if count is None else variance/count))

    # Tail scale is in sigmoid-logit coordinates and includes both limiting
    # responses. Dense sign-change witnesses are independently bracketed and
    # solved in log-X. This oracle is for well-separated selected roots, not
    # a general guarantee of completeness for arbitrary input.
    def roots_at_resolution(n):
        width = 90 / (abs(hill) * np.log(10) * min(1., asymmetry))
        grid = np.linspace(location - width, location + width, n)
        values = residual(grid)
        changes = np.flatnonzero(np.signbit(values[:-1]) != np.signbit(values[1:]))
        return [float(brentq(lambda z: float(residual(np.array([z]))[0]),
                             grid[i], grid[i+1], xtol=1e-13)) for i in changes], values

    roots, values = roots_at_resolution(16001)
    check, _ = roots_at_resolution(32001)
    if len(roots) != len(check) or not np.allclose(roots, check, rtol=1e-10, atol=1e-10):
        raise RuntimeError("Independent inverse reference roots are not stable")
    low_plateau = bottom if hill > 0 else top
    high_plateau = top if hill > 0 else bottom
    indices = [0, 1] if hill > 0 else [1, 0]
    tails = [(plateau-target)**2 - critical**2*(covariance[index,index]+
             (0 if count is None else variance/count))
             for plateau, index in zip([low_plateau,high_plateau], indices)]
    if (values[0]<0)!=(tails[0]<0) or (values[-1]<0)!=(tails[1]<0):
        raise RuntimeError("Independent reference tail signs are not established")

    def physical(value):
        if value == -np.inf:
            return 0. if raw_concentration else "-infinity"
        if value == np.inf:
            return "+infinity"
        return float(10**value if raw_concentration else value)

    edges = [-np.inf, *roots, np.inf]
    negative = tails[0] < 0
    intervals = []
    for lower, upper in zip(edges, edges[1:]):
        if negative:
            intervals.append({"lower": physical(lower), "upper": physical(upper)})
        negative = not negative
    if len(intervals) > 1:
        kind = "disjoint"
    elif not intervals:
        kind = "empty"
    elif not roots:
        kind = "all-domain" if raw_concentration else "all-real"
    elif any(isinstance(v,str) for v in intervals[0].values()):
        kind = "one-sided"
    else:
        kind = "bounded"
    return {"y": float(target), "level": level, "interval": "mean" if count is None else "prediction",
            "count": count, "kind": kind, "intervals": intervals}


def reference(name, mode, true, x, fixed=None, raw_concentration=False):
    fixed = fixed or {}
    true = np.asarray(true, dtype=float)
    x = np.asarray(x, dtype=float)
    expected, _ = equation(true, x, raw_concentration)
    groups = []
    for i, (value, mean) in enumerate(zip(x, expected)):
        n = 2 + i % 4
        noise = np.linspace(-0.15, 0.15, n)
        ys = mean + 0.035 * np.sin(i * 1.7) + noise
        groups.append([float(value), ys.tolist()])
    target_x = [float(x[0]), 10**0.37 if raw_concentration else 0.37, float(x[-1])]
    free = np.asarray([i for i in range(len(true)) if i not in fixed], dtype=int)
    start = true.copy()
    for i, value in fixed.items():
        start[i] = value
    bounds = np.full(len(true), -np.inf)
    if len(true) == 5:
        bounds[4] = 0.0
    references = {}
    for unit in ("individual", "mean"):
        if unit == "individual":
            fit_x = np.repeat(x, [len(ys) for _, ys in groups])
            fit_y = np.concatenate([ys for _, ys in groups])
        else:
            fit_x = x
            fit_y = np.asarray([np.mean(ys) for _, ys in groups])

        def expand(vector):
            parameters = start.copy()
            parameters[free] = vector
            return parameters

        def residual(vector):
            return equation(expand(vector), fit_x, raw_concentration)[0] - fit_y

        def jacobian(vector):
            return equation(expand(vector), fit_x, raw_concentration)[1][:, free]

        fitted = least_squares(residual, start[free], jac=jacobian,
                               bounds=(bounds[free], np.inf),
                               ftol=1e-14, xtol=1e-14, gtol=1e-13)
        if not fitted.success:
            raise RuntimeError(f"{name}/{unit}: independent optimization failed")
        coefficients = expand(fitted.x)
        df = len(fit_y) - len(free)
        sse = float(fitted.fun @ fitted.fun)
        variance = sse / df
        covariance = np.zeros((len(true), len(true)))
        covariance[np.ix_(free, free)] = variance * np.linalg.inv(fitted.jac.T @ fitted.jac)
        targets = []
        for value in target_x:
            y, gradient = equation(coefficients, np.array([value]), raw_concentration)
            estimate = float(y[0])
            mean_variance = float(gradient[0] @ covariance @ gradient[0])
            for level in (90, 95):
                for count in (None, 1, 3):
                    half = float(t.ppf(0.5 + level / 200, df) *
                                 np.sqrt(mean_variance + (0 if count is None else variance / count)))
                    targets.append({"x": value, "estimate": estimate, "level": level,
                                    "interval": "mean" if count is None else "prediction",
                                    "count": count, "lower": estimate - half,
                                    "upper": estimate + half})
        inverse_targets = []
        for fraction in (.003, .13, .5, .87, .997):
            target = coefficients[0] + (coefficients[1]-coefficients[0])*fraction
            for count in (None, 1, 3):
                inverse_targets.append(inverse_reference(coefficients, covariance, variance, df, target,
                                                         95, count, raw_concentration))
        references[unit] = {"coefficients": coefficients.tolist(), "df": df, "sse": sse,
                            "covariance": covariance.tolist(), "targets": targets,
                            "inverseTargets": inverse_targets}
    names = ("Bottom", "Top", "LogIC50", "HillSlope")
    fit_spec = {"xScale": "raw-concentration" if raw_concentration else "log10"}
    if fixed:
        fit_spec["parameters"] = {names[i]: {"fixed": True, "value": v} for i, v in fixed.items()}
    return {"name": name, "mode": mode, "fitSpec": fit_spec,
            "groups": groups, "references": references}


def main():
    x = np.linspace(-3, 3, 17)
    cases = [
        reference("4PL rising log", "doseResponse4pl", [2, 10, .25, 1.1], x),
        reference("4PL falling log", "doseResponse4pl", [2, 10, .25, -1.1], x),
        reference("4PL zero-dose", "doseResponse4pl", [2, 10, .25, 1.1],
                  np.r_[0., 10**x], raw_concentration=True),
        reference("4PL fixed plateaus and slope", "doseResponse4pl", [2, 10, .25, 1.1],
                  x, {0: 2, 1: 10, 3: 1.1}),
        reference("5PL rising asymmetric", "doseResponse5pl", [2, 10, .25, 1.1, 1.8], x),
        reference("5PL falling asymmetric", "doseResponse5pl", [2, 10, .25, -1.1, .6], x),
    ]
    destination = Path(__file__).resolve().parents[1] / "__tests__/fixtures/dose-response-prediction-oracle.json"
    destination.write_text(json.dumps({"cases": cases}, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(cases)} cases / {len(cases)*2} reference fits / "
          f"{sum(len(ref['targets']) for case in cases for ref in case['references'].values())} target intervals")


if __name__ == "__main__":
    main()
