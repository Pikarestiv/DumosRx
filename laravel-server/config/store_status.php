<?php

return [
    'stopped_after_days' => 14,
    'stock_value_red_ratio' => 0.01,
    'offline_after_hours' => 24,
    'failing_window_hours' => 24,
    'failing_rejection_reasons' => ['server_error', 'store_limit_exceeded'],
    'setting_up_days' => 14,
    'quiet_selling_days' => 3,
    'selling_weekday_window_weeks' => 4,
    'selling_weekday_min_weeks' => 2,
    'sales_count_days' => 30,
    'offline_needs_you_after_hours' => 48,
    'setting_up_needs_you_after_days' => 3,
    'trial_ending_within_days' => 3,
    'needs_you_max_age_days' => 30,
    'refresh_throttle_minutes' => 5,
    'refresh_chunk' => 100,
];
