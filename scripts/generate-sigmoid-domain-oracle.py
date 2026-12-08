"""Independent SciPy references for nonlinear sigmoid domain regression.

Regenerate from the repository root with:
    python scripts/generate-sigmoid-domain-oracle.py

All observations are synthetic. The reference does not import Graphitix.
"""
import json
from pathlib import Path

import numpy as np
from scipy.optimize import brentq, least_squares
from scipy.special import expit, log_expit
from scipy.stats import f


def predict(mode, p, x):
    if mode == "doseResponse3pl":
        top, center, hill = p
        return top * expit(np.log(10) * (x - center) * hill)
    if mode == "doseResponse5pl":
        bottom, top, location, hill, asymmetry = p
        z = np.log(10) * (x - location) * hill
        return bottom + (top - bottom) * np.exp(asymmetry * log_expit(z))
    if mode == "bindingCompetitive":
        top, bottom, ic50, hill = p
        amplitude = top - bottom
    else:
        amplitude, ic50, hill, bottom = p
    log_x = np.full_like(x, -np.inf)
    np.log(x, out=log_x, where=x > 0)
    return bottom + amplitude * expit(-hill * (log_x - np.log(ic50)))


def jacobian(mode, p, x):
    if mode == "doseResponse3pl":
        top, center, hill = p
        z = np.log(10) * (x - center) * hill
        q = expit(z)
        d = top * q * expit(-z) * np.log(10)
        return np.column_stack((q, -d * hill, d * (x - center)))
    if mode == "doseResponse5pl":
        bottom, top, location, hill, a = p
        z = np.log(10) * (x - location) * hill
        q = np.exp(a * log_expit(z))
        d = (top - bottom) * a * q * expit(-z) * np.log(10)
        return np.column_stack((1 - q, q, -d * hill, d * (x - location),
                                (top - bottom) * q * log_expit(z)))
    if mode == "bindingCompetitive":
        top, bottom, ic50, hill = p
        amplitude = top - bottom
    else:
        amplitude, ic50, hill, bottom = p
    log_x = np.full_like(x, -np.inf)
    np.log(x, out=log_x, where=x > 0)
    ratio = log_x - np.log(ic50)
    z = -hill * ratio
    q = expit(z)
    d = amplitude * q * expit(-z)
    slope = np.zeros_like(x)
    np.multiply(-d, ratio, out=slope, where=x > 0)
    concentration = d * hill / ic50
    if mode == "bindingCompetitive":
        return np.column_stack((q, 1 - q, concentration, slope))
    return np.column_stack((q, concentration, slope, np.ones_like(x)))


def lower_bounds(mode):
    return {
        "doseResponse3pl": [-np.inf] * 3,
        "doseResponse5pl": [-np.inf] * 4 + [0],
        "bindingCompetitive": [-np.inf, -np.inf, 0, 0],
        "enzymeKineticsInhibition": [-np.inf, 0, 0, -np.inf],
    }[mode]


def fit_case(name, mode, true, x, profile_index=None):
    means = predict(mode, true, x) + 0.04 * np.sin(np.arange(len(x)))
    ys = means[:, None] + np.array([-0.1, 0, 0.1])
    raw_x = np.repeat(x, 3)
    raw_y = ys.ravel()
    lo = np.array(lower_bounds(mode))
    hi = np.full(len(lo), np.inf)
    def residual(p):
        return predict(mode, p, raw_x) - raw_y
    def derivative(p):
        return jacobian(mode, p, raw_x)
    def solve(fun, jac, start, bounds):
        result = least_squares(fun, start, jac=jac, bounds=bounds,
                               ftol=1e-14, xtol=1e-14, gtol=1e-13)
        if not result.success:
            raise RuntimeError(f"{name}: independent optimization failed")
        return result
    model = solve(residual, derivative, true, (lo, hi))
    sse = float(np.dot(model.fun, model.fun))
    result = {
        "name": name, "mode": mode, "groups": list(zip(x.tolist(), ys.tolist())),
        "coefficients": model.x.tolist(), "sse": sse,
        "predictions": predict(mode, model.x, x).tolist(),
        "df": len(raw_y) - len(true),
    }
    def nuisance(index, value):
        free = np.arange(len(lo)) != index
        p = model.x.copy()
        p[index] = value
        def fun(v):
            p[free] = v
            return residual(p)
        def jac(v):
            p[free] = v
            return derivative(p)[:, free]
        refit = solve(fun, jac, model.x[free], (lo[free], hi[free]))
        p[free] = refit.x
        return p, float(np.dot(refit.fun, refit.fun))
    if profile_index is not None:
        critical = sse * (1 + f.ppf(.95, 1, result["df"]) / result["df"])
        center = model.x[profile_index]
        def objective(v):
            return nuisance(profile_index, v)[1] - critical
        endpoints = []
        for direction in [-1, 1]:
            step = 0.001
            for _ in range(40):
                outer = center + direction * step
                if objective(outer) >= 0:
                    break
                step *= 2
            else:
                raise RuntimeError(f"{name}: profile not bracketed")
            endpoints.append(brentq(objective, min(center, outer),
                                     max(center, outer), xtol=1e-12))
        result["slopeProfile"] = endpoints
    if name == "3PL steep rising":
        result["constrained"] = {}
        for slope in [10, 17]:
            p, ss = nuisance(2, slope)
            result["constrained"][str(slope)] = {"coefficients": p.tolist(), "sse": ss}
    return result


def main():
    x = np.arange(-10, 11) * .2
    wide = np.arange(-30, 31) * .2
    concentrations = np.concatenate(([0.0], 10 ** x))
    cases = [
        fit_case("3PL steep rising", "doseResponse3pl", [90, .13, 16], x, 2),
        fit_case("3PL steep falling", "doseResponse3pl", [90, .13, -16], x),
        fit_case("3PL negative amplitude", "doseResponse3pl", [-90, .13, 16], x),
        fit_case("5PL rising", "doseResponse5pl", [5, 90, .13, 2, 1.3], x, 3),
        fit_case("5PL falling", "doseResponse5pl", [5, 90, .13, -2, 1.3], x),
        fit_case("5PL steep rising", "doseResponse5pl", [5, 90, .13, 16, 1.3], x),
        fit_case("5PL steep falling", "doseResponse5pl", [5, 90, .13, -16, 1.3], x),
        fit_case("5PL small asymmetry", "doseResponse5pl", [5, 90, .13, 2, .05], wide),
        fit_case("5PL large asymmetry", "doseResponse5pl", [5, 90, .13, 2, 12], wide),
        fit_case("competitive binding", "bindingCompetitive", [90, 5, 10**.13, 16], concentrations, 3),
        fit_case("enzyme inhibition", "enzymeKineticsInhibition", [85, 10**.13, 16, 5], concentrations, 2),
    ]
    destination = Path(__file__).resolve().parents[1] / "__tests__/fixtures/regression-sigmoid-domain-oracle.json"
    destination.write_text(json.dumps({"cases": cases}, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(cases)} independent reference cases")


if __name__ == "__main__":
    main()

