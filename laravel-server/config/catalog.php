<?php

return [
    'refresh_enabled' => env('CATALOG_REFRESH_ENABLED', false),
    'run_budget_seconds' => (float) env('CATALOG_RUN_BUDGET_SECONDS', 20),
];
