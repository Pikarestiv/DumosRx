<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use Illuminate\Support\Facades\Log;

abstract class AdminBaseController extends Controller
{
    protected function withErrorResponse(string $logLabel, string $failureMessage, callable $callback, bool $withReason = false)
    {
        try {
            return $callback();
        } catch (\Illuminate\Validation\ValidationException $e) {
            throw $e;
        } catch (\Exception $e) {
            Log::error("Admin {$logLabel} Error: ".$e->getMessage());

            return response()->json(['error' => $failureMessage.($withReason ? ': '.$e->getMessage() : '')], 500);
        }
    }
}
