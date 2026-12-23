<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/** A device held for an online order under its claim token (device-tracking design 4.2, 6.8.1). Server-only.
 * It counts only while the order is pending and its token is the order's live claim token: never stored as void. */
class OnlineOrderUnitAllocation extends Model
{
    use HasUuids;

    protected $fillable = ['online_order_id', 'online_order_item_id', 'inventory_unit_id', 'claim_token', 'picked_by'];
}
