<?php

return [
    'refresh_enabled' => env('CATALOG_REFRESH_ENABLED', false),
    'retail_matching_enabled' => (bool) env('CATALOG_RETAIL_MATCHING_ENABLED', false),
    'run_budget_seconds' => (float) env('CATALOG_RUN_BUDGET_SECONDS', 15),
];
