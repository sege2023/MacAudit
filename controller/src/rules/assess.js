// Final purchase assessment. Rule order is fixed and every outcome lists
// the findings that caused it, so the verdict is always explainable.
//
//  1. Any critical FAIL                          -> DO NOT PURCHASE
//  2. Any critical UNKNOWN or NOT_TESTED         -> REQUIRES FURTHER INSPECTION
//  3. Any non-critical FAIL                      -> REQUIRES FURTHER INSPECTION
//  4. Any WARNING, UNKNOWN or NOT_TESTED left    -> GOOD CANDIDATE WITH WARNINGS
//  5. Otherwise                                  -> GOOD CANDIDATE

export const VERDICTS = ['GOOD CANDIDATE', 'GOOD CANDIDATE WITH WARNINGS', 'REQUIRES FURTHER INSPECTION', 'DO NOT PURCHASE'];

export function assess(findings) {
  const f = findings.filter((x) => x.affects_verdict);
  const pick = (pred) => f.filter(pred).map((x) => ({ id: x.id, name: x.name, result: x.result }));

  const criticalFail = pick((x) => x.critical && x.result === 'FAIL');
  if (criticalFail.length) return { verdict: 'DO NOT PURCHASE', rule: 1, because: criticalFail };

  const criticalOpen = pick((x) => x.critical && (x.result === 'UNKNOWN' || x.result === 'NOT_TESTED'));
  const fail = pick((x) => !x.critical && x.result === 'FAIL');
  if (criticalOpen.length || fail.length) {
    return { verdict: 'REQUIRES FURTHER INSPECTION', rule: criticalOpen.length ? 2 : 3, because: [...criticalOpen, ...fail] };
  }

  const soft = pick((x) => ['WARNING', 'UNKNOWN', 'NOT_TESTED'].includes(x.result));
  if (soft.length) return { verdict: 'GOOD CANDIDATE WITH WARNINGS', rule: 4, because: soft };

  return { verdict: 'GOOD CANDIDATE', rule: 5, because: [] };
}

export function counts(findings) {
  const c = { PASS: 0, WARNING: 0, FAIL: 0, UNKNOWN: 0, NOT_TESTED: 0 };
  findings.forEach((x) => { c[x.result] = (c[x.result] || 0) + 1; });
  return c;
}
