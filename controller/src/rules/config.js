// All thresholds and expected configurations live here, and only here.
// They are buying preferences, not Apple's official failure limits.

export const RESULTS = ['PASS', 'WARNING', 'FAIL', 'UNKNOWN', 'NOT_TESTED'];

export const DEFAULT_THRESHOLDS = {
  battery: {
    pass_min_pct: 90,      // >= 90% maximum capacity: PASS
    warn_min_pct: 80,      // 80–89%: WARNING (negotiate); < 80%: FAIL
    cycle_warn: 800,       // cycle count at or above this: WARNING
    raw_vs_reported_gap_pct: 5, // macOS figure vs raw gauge disagreeing by more: WARNING
    service_is_blocking: false, // true = "Service Recommended" means DO NOT PURCHASE
  },
  storage: {
    capacity_tolerance: 0.05, // advertised TB vs measured bytes, ±5%
  },
  logs: {
    panic_warn: 1,   // >= 1 panic in 30 days: WARNING
    panic_fail: 3,   // >= 3 panics in 30 days: FAIL
  },
};

// Known Apple Silicon MacBook Pro identifiers (extend as needed).
export const MODELS = {
  'MacBookPro18,3': { name: 'MacBook Pro (14-inch, 2021)', chip: 'Apple M1 Pro' },
  'MacBookPro18,4': { name: 'MacBook Pro (14-inch, 2021)', chip: 'Apple M1 Max' },
  'MacBookPro18,1': { name: 'MacBook Pro (16-inch, 2021)', chip: 'Apple M1 Pro' },
  'MacBookPro18,2': { name: 'MacBook Pro (16-inch, 2021)', chip: 'Apple M1 Max' },
  'Mac14,9': { name: 'MacBook Pro (14-inch, 2023)', chip: 'Apple M2 Pro' },
  'Mac14,5': { name: 'MacBook Pro (14-inch, 2023)', chip: 'Apple M2 Max' },
  'Mac14,10': { name: 'MacBook Pro (16-inch, 2023)', chip: 'Apple M2 Pro' },
  'Mac14,6': { name: 'MacBook Pro (16-inch, 2023)', chip: 'Apple M2 Max' },
};

// Expected configurations the operator can choose when starting a session.
export const PROFILES = {
  'mbp14-m1pro-10c16g-32-1tb': {
    label: '14" MacBook Pro M1 Pro · 10-core CPU · 16-core GPU · 32 GB · 1 TB',
    model_identifiers: ['MacBookPro18,3'],
    chip: 'Apple M1 Pro',
    cpu_cores: 10,
    gpu_cores: 16,
    memory_gb: 32,
    storage_tb: 1,
  },
  'mbp14-m2pro-12c19g-32-1tb': {
    label: '14" MacBook Pro M2 Pro · 12-core CPU · 19-core GPU · 32 GB · 1 TB',
    model_identifiers: ['Mac14,9'],
    chip: 'Apple M2 Pro',
    cpu_cores: 12,
    gpu_cores: 19,
    memory_gb: 32,
    storage_tb: 1,
  },
};
